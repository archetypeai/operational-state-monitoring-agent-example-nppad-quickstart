/**
 * The plant: replays one NPPAD accident run from the Stage 6 delivery files, a
 * 16-row window (160 s of plant time at one row every 10 s) at a time, as the
 * control room's instruments would deliver it.
 *
 *   data/roles/delivery/<file>.csv ──► nppad/sensors   whole windows, z-scored, for the bridge
 *                                  └─► nppad/raw       the same rows in engineering units, for the page
 *   nppad/status (retained)  where the replay is, the run list, speed, windows per query,
 *                            and the run's truth once it is revealed
 *   nppad/control            the page's clicks: play, pause, restart, select, next, reveal, speed, wpq;
 *                            sync (a page that just opened) -> nppad/history, the run so far
 *
 * - PROCESS TIME, NOT WALL-CLOCK TIME. A run is the first 30 minutes after the
 *   accident starts (180 rows, 11 windows). At plant time that is half an hour of
 *   watching; the replay runs at a multiple of it (80× by default: a window every
 *   2 s, a run in about 22 s), and the page's clock reads plant time.
 * - HELD BY THE AGENT. Never more than a few windows ahead of its answers, and
 *   none while the bridge has no running agent. "Max" sends as fast as it answers.
 * - THE ACCIDENT IS NOT NAMED. The selector says "RUN 037", never "SGTR, 60%": a
 *   crew diagnosing a transient doesn't know what it is, and the agent's call is
 *   only worth watching if the viewer doesn't either. The run numbers are a seeded
 *   shuffle, so they carry no hint. The truth goes out on nppad/status when the run
 *   ends, or when the viewer asks (reveal).
 * - A NEW RUN IS A NEW EPOCH. Selecting, restarting or moving on bumps it, and the
 *   bridge and the page drop anything from before.
 *
 * Env (app-serving/.env): RUN (a run number), SPEED (40, 80, 160, 320 or max),
 * WINDOWS_PER_QUERY.
 */
import mqtt from 'mqtt';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, BROKER_URL, loadEnv, readJson } from './common.js';

loadEnv();
const ROLES = path.join(REPO, 'data', 'roles');
const manifest = readJson(path.join(ROLES, 'manifest.json'));
const zscore = readJson(path.join(ROLES, 'zscore_stats.json'));
if (!manifest || !zscore) {
	console.error('replayer: no data/roles/: build the role files (Stages 1–3)');
	process.exit(1);
}
const CHANNELS = zscore.channels;
const ROW_S = manifest.step_ms / 1000; // 10 s a row
const SPEEDS = [40, 80, 160, 320, 'max'];
const SEED = 20261211;

/** A deterministic shuffle, so "RUN 037" is the same run in every rehearsal. */
function shuffle(n, seed) {
	const ids = [...Array(n).keys()];
	let s = seed >>> 0;
	for (let i = n - 1; i > 0; i--) {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		const j = s % (i + 1);
		[ids[i], ids[j]] = [ids[j], ids[i]];
	}
	return ids;
}

/** Stage 6's delivery files, one accident run each, in a shuffled order. The truth
 *  (the agent's state, NPPAD's own type and its severity) stays here until revealed. */
const files = manifest.delivery.files
	.filter((f) => fs.existsSync(path.join(ROLES, f.file)))
	.sort((a, b) => a.file.localeCompare(b.file));
const order = shuffle(files.length, SEED);
const RUNS = order.map((k, id) => {
	const f = files[k];
	const [source, severity] = f.recording.split('_');
	const label = Object.keys(f.seconds ?? {})[0] ?? source;
	return {
		id,
		name: `RUN ${String(id + 1).padStart(3, '0')}`,
		file: f.file,
		rows: f.rows,
		truth: { state: label, source, severity: Number(severity) }
	};
});
if (!RUNS.length) {
	console.error('replayer: no delivery files in data/roles/delivery/');
	process.exit(1);
}

const pickSpeed = (v) => (SPEEDS.includes(v) ? v : SPEEDS.includes(Number(v)) ? Number(v) : 80);
const want = Number(process.env.RUN);
const st = {
	// a new replayer's epochs are later than any earlier one's, so a bridge that
	// outlived it doesn't drop the new windows as stale
	epoch: Date.now(),
	run: RUNS[want - 1] ? want - 1 : 0,
	playing: true,
	ended: false,
	revealed: false,
	index: 0,
	total: 0,
	speed: pickSpeed(process.env.SPEED ?? 80),
	wpq: Math.min(8, Math.max(1, Number(process.env.WINDOWS_PER_QUERY ?? 1) || 1)),
	throttled: false,
	waiting: 'the agent'
};
/** The bridge's last nppad/agent message: its window size and whether it is running. */
let agent = null;
let answered = 0;
let sent = 0;
/** The current run so far, for a page that opens mid-run: its nppad/raw and nppad/results payloads. */
let history = { epoch: -1, raw: [], results: [] };
let lastAnswer = Date.now();
/** After this long with no answer, stop waiting for windows a restarted bridge lost. */
const STALL_MS = 30_000;

const client = mqtt.connect(BROKER_URL, { clientId: `nppad-replayer-${Date.now()}` });

function publishStatus() {
	const r = RUNS[st.run];
	client.publish(
		'nppad/status',
		JSON.stringify({
			...st,
			channels: CHANNELS,
			std: zscore.std,
			rowSeconds: ROW_S,
			window: agent?.window ?? manifest.window,
			runName: r.name,
			runRows: r.rows,
			truth: st.revealed ? r.truth : null,
			runs: RUNS.map(({ id, name, rows }) => ({ id, name, rows }))
		}),
		{ retain: true, qos: 1 }
	);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The run's rows: timestamps in ms and z-scored values, channel-first. */
function readRun(file) {
	const lines = fs.readFileSync(path.join(ROLES, file), 'utf8').trim().split('\n');
	const header = lines[0].split(',');
	const cols = CHANNELS.map((c) => header.indexOf(c));
	const ts = [];
	const x = CHANNELS.map(() => []);
	for (const line of lines.slice(1)) {
		const v = line.split(',');
		ts.push(Math.round(Number(v[0]) * 1000));
		cols.forEach((c, k) => x[k].push(Number(v[c])));
	}
	return { ts, x };
}
const raw = (k, z) => +(z * zscore.std[k] + zscore.mean[k]).toPrecision(5);

/** Replay one run until it ends or the epoch moves on. */
async function play(epoch) {
	const r = RUNS[st.run];
	const W = agent.window;
	const { ts, x } = readRun(r.file);
	st.total = Math.floor(ts.length / W);
	let due = Date.now();
	// The run's first row, in engineering units: the page measures change since the
	// accident started from it (the SG A/B rule).
	const first = JSON.stringify({
		epoch,
		run: r.id,
		index: -1,
		start: CHANNELS.map((_, k) => raw(k, x[k][0]))
	});
	history = { epoch, raw: [first], results: [] };
	client.publish('nppad/raw', first);
	for (let index = 0; index < st.total; index++) {
		for (;;) {
			if (st.epoch !== epoch) return;
			const ahead = sent - answered;
			const limit = Math.max(4, 2 * st.wpq);
			st.waiting = !agent?.running
				? 'the agent'
				: !st.playing
					? null
					: ahead >= limit
						? 'answers'
						: null;
			if (st.playing && agent?.running && ahead < limit) break;
			if (ahead >= limit && agent?.running && Date.now() - lastAnswer > STALL_MS) {
				console.warn(
					`replayer: no answer for ${STALL_MS / 1000} s; not waiting for ${ahead} window(s)`
				);
				answered = sent;
			}
			if (Date.now() > due) due = Date.now();
			await sleep(50);
		}
		if (st.speed !== 'max') {
			const wait = due - Date.now();
			if (wait > 0) await sleep(wait);
			due = Math.max(due, Date.now() - 1000) + (W * ROW_S * 1000) / st.speed;
		}
		if (st.epoch !== epoch) return;
		st.throttled = st.speed !== 'max' && sent - answered >= Math.max(4, 2 * st.wpq) - 1;
		const a = index * W;
		const win = x.map((col) => col.slice(a, a + W));
		const start_ms = ts[a];
		const finish_ms = ts[a + W - 1];
		client.publish(
			'nppad/sensors',
			JSON.stringify({ epoch, run: r.id, index, start_ms, finish_ms, x: win }),
			{ qos: 1 }
		);
		sent++;
		const rows = JSON.stringify({
			epoch,
			run: r.id,
			index,
			start_ms,
			finish_ms,
			rows: win.map((col, k) => col.map((z) => raw(k, z)))
		});
		history.raw.push(rows);
		client.publish('nppad/raw', rows);
		st.index = index + 1;
		publishStatus();
	}
	st.ended = true;
	st.playing = false;
	st.revealed = true;
	publishStatus();
}

/** Start the selected run from its first window, as a new epoch. */
function restart() {
	st.epoch++;
	st.index = 0;
	st.ended = false;
	st.revealed = false;
	st.throttled = false;
	sent = answered = 0;
	publishStatus();
	run();
}

let running = null;
async function run() {
	const epoch = st.epoch;
	await running;
	if (epoch !== st.epoch || !agent?.window) return;
	running = play(epoch).catch((e) => console.error(`replayer: ${e.message}`));
	await running;
}

client.on('connect', () => {
	client.subscribe(['nppad/control', 'nppad/agent', 'nppad/results'], { qos: 1 });
	console.log(`replayer: ${RUNS.length} delivery run(s); starting on ${RUNS[st.run].name}`);
	publishStatus();
});
client.on('message', (topic, payload) => {
	let m;
	try {
		m = JSON.parse(payload.toString());
	} catch {
		return;
	}
	if (topic === 'nppad/results') {
		if (m.epoch === st.epoch) answered++;
		if (m.epoch === history.epoch) history.results.push(payload.toString());
		lastAnswer = Date.now();
		return;
	}
	if (topic === 'nppad/agent') {
		const first = !agent?.window && m.window;
		if (m.running && (!agent?.running || m.agent !== agent.agent)) {
			answered = sent;
			lastAnswer = Date.now();
		}
		agent = m;
		if (first) restart();
		return;
	}
	const { action, value } = m;
	if (action === 'sync') {
		const { epoch, raw: r, results } = history;
		client.publish(
			'nppad/history',
			`{"epoch":${epoch},"raw":[${r.join(',')}],"results":[${results.join(',')}]}`
		);
		return;
	}
	if (action === 'play') {
		if (st.ended) return restart();
		st.playing = true;
	} else if (action === 'pause') st.playing = false;
	else if (action === 'restart') {
		st.playing = true;
		return restart();
	} else if (action === 'select' || action === 'next') {
		const id = action === 'next' ? (st.run + 1) % RUNS.length : Number(value);
		if (!RUNS[id] || (action === 'select' && id === st.run)) return;
		st.run = id;
		st.playing = true;
		return restart();
	} else if (action === 'reveal') st.revealed = true;
	else if (action === 'speed') st.speed = pickSpeed(value);
	else if (action === 'wpq') st.wpq = Math.min(8, Math.max(1, Number(value) || 1));
	publishStatus();
});
client.on('error', (e) => console.error('replayer mqtt error:', e.message));

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
	process.on(sig, () => client.end(false, {}, () => process.exit(0)));
