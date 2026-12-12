/**
 * The ten accident states and the twelve channels: the one place a state turns
 * into a name and a colour, and a channel into an instrument, a unit and a place
 * in the plant. Names and units are NPPAD's (README, Table 1 and the variable list).
 */

/** In the model's order (alphabetical, as the platform emits p_<state>). */
export const STATES = ['FLB', 'LLB', 'LOCA', 'LR', 'MD', 'RI', 'RW', 'SGTR', 'SLBIC', 'SLBOC'];

/** @type {Record<string, {label: string, name: string, color: string, what: string, severity: string}>} */
export const STATE_META = {
	LOCA: {
		label: 'LOCA',
		name: 'Loss of coolant accident',
		color: 'var(--state-loca)',
		what: 'a break in the reactor coolant system, hot or cold leg',
		severity: '% of a 100 cm² break'
	},
	LLB: {
		label: 'LLB',
		name: 'Letdown line break',
		color: 'var(--state-llb)',
		what: 'coolant lost from the letdown line, in the auxiliary building',
		severity: '% of nominal letdown flow'
	},
	SGTR: {
		label: 'SGTR',
		name: 'Steam generator tube rupture',
		color: 'var(--state-sgtr)',
		what: 'primary coolant leaking into one steam generator',
		severity: '% of one full tube rupture'
	},
	SLBIC: {
		label: 'SLBIC',
		name: 'Steam line break, inside containment',
		color: 'var(--state-slbic)',
		what: 'a main steam line break inside the reactor building',
		severity: '% of a 100 cm² break'
	},
	SLBOC: {
		label: 'SLBOC',
		name: 'Steam line break, outside containment',
		color: 'var(--state-slboc)',
		what: 'a main steam line break outside the reactor building',
		severity: '% of a 100 cm² break'
	},
	FLB: {
		label: 'FLB',
		name: 'Feedwater line break',
		color: 'var(--state-flb)',
		what: 'a break in the feedwater line to the steam generators',
		severity: '% of a 100 cm² break'
	},
	LR: {
		label: 'LR',
		name: 'Load rejection',
		color: 'var(--state-lr)',
		what: 'the turbine suddenly shedding load',
		severity: '% of full load rejected'
	},
	MD: {
		label: 'MD',
		name: 'Moderator dilution',
		color: 'var(--state-md)',
		what: 'unborated water injected into the coolant',
		severity: '% of unborated injection'
	},
	RI: {
		label: 'RI',
		name: 'Rod insertion',
		color: 'var(--state-ri)',
		what: 'control rods driven into the core',
		severity: '% inserted'
	},
	RW: {
		label: 'RW',
		name: 'Rod withdrawal',
		color: 'var(--state-rw)',
		what: 'control rods driven out of the core',
		severity: '% withdrawn'
	}
};

/** NPPAD's own types behind a merged state. @type {Record<string, string>} */
export const SOURCE_NAME = {
	LOCA: 'hot leg',
	LOCAC: 'cold leg',
	SGATR: 'steam generator A',
	SGBTR: 'steam generator B'
};

export const stateColor = (/** @type {string | null | undefined} */ s) =>
	(s && STATE_META[s]?.color) || 'var(--color-muted-foreground)';
export const stateLabel = (/** @type {string | null | undefined} */ s) =>
	(s && STATE_META[s]?.label) || '—';

/**
 * The channels the agent is given, by where they are in the plant. `log`: drawn on a
 * log scale (radiation counts span decades).
 * @type {Record<string, {label: string, unit: string, unitKey: string, log?: boolean}>}
 */
export const CHANNEL_META = {
	VOID: { label: 'RCS void', unit: '%', unitKey: 'core' },
	LVPZ: { label: 'Pressurizer level', unit: '%', unitKey: 'pzr' },
	HTR: { label: 'Pressurizer heater', unit: 'kW', unitKey: 'pzr' },
	NSGA: { label: 'SG A level (NR)', unit: '%', unitKey: 'sga' },
	NSGB: { label: 'SG B level (NR)', unit: '%', unitKey: 'sgb' },
	LWRB: { label: 'Containment sump', unit: 'm', unitKey: 'rb' },
	RM1: { label: 'Rad · containment air', unit: 'CPM', unitKey: 'rb', log: true },
	RM2: { label: 'Rad · steam line', unit: 'CPM', unitKey: 'steam', log: true },
	TBLD: { label: 'Turbine load', unit: '%', unitKey: 'turbine' },
	RM3: { label: 'Rad · condenser off-gas', unit: 'CPM', unitKey: 'condenser', log: true },
	RM4: { label: 'Rad · aux building air', unit: 'CPM', unitKey: 'aux', log: true },
	TKLV: { label: 'RWST volume', unit: 'm³', unitKey: 'rwst' }
};

/** The plant's parts, as the diagram draws them, and the channels each one carries. @type {Record<string, {label: string}>} */
export const UNITS = {
	core: { label: 'Reactor' },
	pzr: { label: 'Pressurizer' },
	sga: { label: 'SG A' },
	sgb: { label: 'SG B' },
	rb: { label: 'Containment' },
	steam: { label: 'Steam line' },
	turbine: { label: 'Turbine' },
	condenser: { label: 'Condenser' },
	aux: { label: 'Aux building' },
	rwst: { label: 'RWST' }
};
export const unitChannels = (/** @type {string} */ key) =>
	Object.entries(CHANNEL_META)
		.filter(([, m]) => m.unitKey === key)
		.map(([c]) => c);

/** Change since the accident started, in the library's standard deviations, at which a
 *  part of the plant counts as moved, and as moved a lot. On the delivery runs most
 *  channels hardly move in 30 minutes, and the top tenth of channel-runs move 2–4 σ. */
export const MOVED = 0.25;
export const MOVED_A_LOT = 1;

/** The SG A/B rule (prep/check_sg_side.py): the ruptured generator's narrow-range level
 *  rises more than the other's, measured from the accident's start. 84 of 84 held-out
 *  runs from minute 2 to minute 30; at minute 1 nothing has moved yet. */
export const SG_RULE_MIN_S = 120;
/** @param {number} dA @param {number} dB */
export const sgSide = (dA, dB) => (dA === dB ? null : dA > dB ? 'A' : 'B');

/** Seconds as m:ss. @param {number} s */
export function clock(s) {
	const t = Math.max(0, Math.round(s));
	return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** A reading, to a sensible precision. @param {number | undefined} v */
export function fmt(v) {
	if (v === undefined || !Number.isFinite(v)) return '—';
	const a = Math.abs(v);
	return a >= 1000 ? Math.round(v).toLocaleString() : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(2);
}
