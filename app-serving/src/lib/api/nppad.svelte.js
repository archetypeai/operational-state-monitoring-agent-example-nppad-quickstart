/**
 * The one MQTT-backed store the page reads from. The browser subscribes to
 * mosquitto's WebSocket listener directly; there is no backend.
 *
 *   nppad/raw       replayer -> a window's rows in engineering units (index -1: the run's first row)
 *   nppad/status    replayer -> where the replay is, the run list, speed, the truth once revealed (retained)
 *   nppad/agent     bridge   -> the serving agent: starting, running, replacing (retained)
 *   nppad/results   bridge   -> the served agent's answer for one window
 *   nppad/history   replayer -> the current run so far (raw and results), asked for with
 *                               {action: 'sync'} on connecting, so a page opened mid-run catches up
 *
 * What the page shows of the agent comes from nppad/results only. The truth arrives
 * on nppad/status when the run ends (or the viewer asks) and never colours a call.
 */
import mqtt from 'mqtt';
import { STATES } from '$lib/states.js';

const WS_PORT = '9011';
/** Points on the embedding trail: the whole run (11 windows) and the one before. */
const MAX_TRAIL = 24;
const RATE_WINDOW_MS = 5000;
export const TOPICS = [
	'nppad/sensors',
	'nppad/raw',
	'nppad/status',
	'nppad/control',
	'nppad/agent',
	'nppad/results'
];

function emptyRun() {
	return {
		/** Each nppad/raw window's rows, by index, so a window applied twice changes nothing.
		 *  @type {Record<number, number[][]>} */
		rawWins: {},
		/** One entry per window, by index.
		 *  @type {{index: number, served?: {state: string, p: Record<string, number>, invalid: boolean}}[]} */
		windows: [],
		/** The run's first row, per channel, in engineering units. @type {number[]} */
		start: [],
		/** Every row so far, per channel, oldest first. @type {number[][]} */
		rows: [],
		/** @type {{x: number, y: number, state: string}[]} */
		trail: [],
		/** State changes the agent called. @type {{index: number, from: string | null, to: string, p: number}[]} */
		changes: [],
		served: 0,
		invalid: 0,
		/** @type {number[]} */
		latency: []
	};
}

class NppadStore {
	connected = $state(false);
	/** @type {any} */
	status = $state(null);
	/** @type {any} */
	agent = $state(null);
	run = $state(emptyRun());
	rate = $state(0);
	/** @type {Record<string, number>} */
	flows = $state(Object.fromEntries(TOPICS.map((t) => [t, 0])));
	/** @type {{manifest: any, ref: Float32Array, state: Float32Array, mean: Float32Array, pc0: Float32Array, pc1: Float32Array} | null} */
	view = $state.raw(null);
	viewMissing = $state(false);

	/** @type {import('mqtt').MqttClient | null} */
	#client = null;
	#epoch = -1;
	/** @type {Record<string, number[]>} */
	#arrivals = Object.fromEntries(TOPICS.map((t) => [t, []]));
	/** @type {number[]} */
	#answers = [];
	/** @type {ReturnType<typeof setInterval> | null} */
	#timer = null;

	connect() {
		if (this.#client) return;
		const url =
			typeof location === 'undefined'
				? `ws://127.0.0.1:${WS_PORT}`
				: `ws://${location.hostname}:${WS_PORT}`;
		this.#client = mqtt.connect(url, {
			clientId: `nppad-app-${Math.random().toString(16).slice(2)}`
		});
		this.#client.on('connect', () => {
			this.connected = true;
			this.#client?.subscribe([...TOPICS, 'nppad/history'], { qos: 0 }, () =>
				this.#publish('sync')
			);
		});
		this.#client.on('close', () => (this.connected = false));
		this.#client.on('error', () => (this.connected = false));
		this.#client.on('message', (topic, payload) => this.#onMessage(topic, payload));
		this.#timer = setInterval(() => {
			const now = Date.now();
			/** @type {Record<string, number>} */
			const flows = {};
			for (const t of TOPICS) {
				this.#arrivals[t] = this.#arrivals[t].filter((x) => now - x < RATE_WINDOW_MS);
				flows[t] = this.#arrivals[t].length / (RATE_WINDOW_MS / 1000);
			}
			this.flows = flows;
			this.#answers = this.#answers.filter((x) => now - x < RATE_WINDOW_MS);
			this.rate = this.#answers.length / (RATE_WINDOW_MS / 1000);
		}, 1000);
		this.loadView();
	}

	disconnect() {
		if (this.#timer) clearInterval(this.#timer);
		this.#client?.end(true);
		this.#client = null;
	}

	/** The library on its two drawn axes, written by fit/library_embeddings.py. */
	async loadView() {
		try {
			const [manifest, buf] = await Promise.all([
				fetch('/library-view.json').then((r) => (r.ok ? r.json() : Promise.reject())),
				fetch('/library-view.bin').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
			]);
			const take = (/** @type {string} */ k) => {
				const l = manifest.layout[k];
				return new Float32Array(
					buf,
					l.offset,
					l.shape.reduce((/** @type {number} */ a, /** @type {number} */ b) => a * b, 1)
				);
			};
			this.view = {
				manifest,
				ref: take('ref'),
				state: take('state'),
				mean: take('mean'),
				pc0: take('pc0'),
				pc1: take('pc1')
			};
		} catch {
			this.viewMissing = true;
		}
	}

	/** A window's embedding on the library's two axes. @param {number[]} e */
	#project(e) {
		const v = this.view;
		if (!v || !Array.isArray(e) || e.length !== v.mean.length) return null;
		let s = 1;
		if (v.manifest.normalize) s = 1 / Math.hypot(...e) || 1;
		let x = 0;
		let y = 0;
		for (let i = 0; i < e.length; i++) {
			const d = e[i] * s - v.mean[i];
			x += v.pc0[i] * d;
			y += v.pc1[i] * d;
		}
		return { x, y };
	}

	/** @param {number} index */
	#window(index) {
		const w = this.run.windows;
		while (w.length <= index) w.push({ index: w.length });
		return w[index];
	}

	/** A channel's latest reading. @param {string} ch */
	latest(ch) {
		const k = this.status?.channels?.indexOf(ch) ?? -1;
		return k < 0 ? undefined : this.run.rows[k]?.at(-1);
	}

	/** A channel's change since the run's first row. @param {string} ch */
	change(ch) {
		const k = this.status?.channels?.indexOf(ch) ?? -1;
		const now = k < 0 ? undefined : this.run.rows[k]?.at(-1);
		return now === undefined || this.run.start[k] === undefined ? 0 : now - this.run.start[k];
	}

	/** The same change, in the library's standard deviations. @param {string} ch */
	sigma(ch) {
		const k = this.status?.channels?.indexOf(ch) ?? -1;
		const sd = k < 0 ? 0 : this.status?.std?.[k];
		return sd ? this.change(ch) / sd : 0;
	}

	/** Plant seconds since the accident started, at the latest row. */
	get elapsed() {
		const n = this.run.rows[0]?.length ?? 0;
		return n ? (n - 1) * (this.status?.rowSeconds ?? 10) : 0;
	}

	/** @param {string} topic @param {Uint8Array} payload */
	#onMessage(topic, payload) {
		if (topic in this.#arrivals) this.#arrivals[topic].push(Date.now());
		if (topic === 'nppad/sensors' || topic === 'nppad/control') return; // counted, not parsed
		let m;
		try {
			m = JSON.parse(payload.toString());
		} catch {
			return;
		}
		if (topic === 'nppad/history') {
			if (m.epoch < this.#epoch) return;
			if (m.epoch !== this.#epoch) {
				this.#epoch = m.epoch;
				this.run = emptyRun();
			}
			for (const w of m.raw ?? []) this.#apply('nppad/raw', w, false);
			for (const w of m.results ?? []) this.#apply('nppad/results', w, false);
			return;
		}
		this.#apply(topic, m, true);
	}

	/** One parsed message. Applying a window or an answer twice changes nothing.
	 *  @param {string} topic @param {any} m @param {boolean} live */
	#apply(topic, m, live) {
		if (topic === 'nppad/status') {
			this.status = m;
			if (m.epoch !== this.#epoch) {
				this.#epoch = m.epoch;
				this.run = emptyRun();
			}
			return;
		}
		if (topic === 'nppad/agent') {
			this.agent = m;
			return;
		}
		if (m.epoch !== this.#epoch) return;
		const r = this.run;
		if (topic === 'nppad/raw') {
			if (m.index === -1) {
				r.start = m.start;
				return;
			}
			if (r.rawWins[m.index]) return;
			r.rawWins[m.index] = m.rows;
			const ordered = Object.keys(r.rawWins).every((i) => Number(i) <= m.index);
			if (ordered)
				m.rows.forEach((/** @type {number[]} */ col, /** @type {number} */ k) => {
					if (!r.rows[k]) r.rows[k] = [];
					r.rows[k].push(...col);
				});
			else {
				// a live window came before the history: rebuild in index order
				const wins = Object.keys(r.rawWins)
					.map(Number)
					.sort((x, y) => x - y)
					.map((i) => r.rawWins[i]);
				r.rows = wins[0].map((/** @type {number[]} */ _, /** @type {number} */ k) =>
					wins.flatMap((w) => w[k])
				);
			}
			return;
		}
		// nppad/results: the agent's answer
		const w = this.#window(m.index);
		if (w.served) return;
		if (live) this.#answers.push(Date.now());
		const invalid = m.invalid === 'true' || m.predicted_state === 'INVALID';
		const p = Object.fromEntries(STATES.map((s) => [s, Number(m[`p_${s}`] ?? 0)]));
		w.served = { state: m.predicted_state, p, invalid };
		r.latency.push(m.latency_ms / (m.windows_in_query || 1));
		if (r.latency.length > 200) r.latency.shift();
		if (invalid) {
			r.invalid++;
			return;
		}
		r.served++;
		const prev = r.changes.at(-1)?.to ?? null;
		if (m.predicted_state !== prev)
			r.changes.push({
				index: m.index,
				from: prev,
				to: m.predicted_state,
				p: p[m.predicted_state] ?? 0
			});
		const xy = m.embedding ? this.#project(m.embedding) : null;
		if (xy) {
			r.trail.push({ ...xy, state: m.predicted_state });
			if (r.trail.length > MAX_TRAIL) r.trail.shift();
		}
	}

	/** @param {string} action @param {unknown} [value] */
	#publish(action, value) {
		this.#client?.publish('nppad/control', JSON.stringify({ action, value }));
	}
	play() {
		this.#publish('play');
	}
	pause() {
		this.#publish('pause');
	}
	restart() {
		this.#publish('restart');
	}
	next() {
		this.#publish('next');
	}
	reveal() {
		this.#publish('reveal');
	}
	/** @param {number} id */
	select(id) {
		this.#publish('select', id);
	}
	/** @param {number | 'max'} v */
	setSpeed(v) {
		this.#publish('speed', v);
	}
	/** @param {number} n */
	setWpq(n) {
		this.#publish('wpq', n);
	}
}

export const nppad = new NppadStore();
