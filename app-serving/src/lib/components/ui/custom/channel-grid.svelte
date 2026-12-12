<script>
	/**
	 * The twelve instruments the agent is given, grouped by where they are in the
	 * plant. Per channel: the run so far (radiation on a log scale, as it spans
	 * decades), the latest reading in its own unit, and the change since the accident
	 * started. The agent gets the same rows z-scored with the library's statistics.
	 */
	import { nppad } from '$lib/api/nppad.svelte.js';
	import { CHANNEL_META, UNITS, MOVED, MOVED_A_LOT, fmt } from '$lib/states.js';
	import { cn } from '$lib/utils';

	/** @type {{class?: string}} */
	let { class: className = '' } = $props();
	const channels = $derived(/** @type {string[]} */ (nppad.status?.channels ?? Object.keys(CHANNEL_META)));
	const groups = $derived(
		Object.entries(UNITS)
			.map(([key, u]) => ({ key, label: u.label, chans: channels.filter((c) => CHANNEL_META[c]?.unitKey === key) }))
			.filter((g) => g.chans.length)
	);
	const total = $derived((nppad.status?.total ?? 11) * (nppad.status?.window ?? 16));

	/** @param {number[] | undefined} v @param {boolean} log @param {number} w @param {number} h */
	function line(v, log, w, h) {
		if (!v || v.length < 2) return '';
		const y = log ? v.map((x) => Math.log10(Math.max(x, 1e-3))) : v;
		let lo = Infinity;
		let hi = -Infinity;
		for (const x of y) {
			lo = Math.min(lo, x);
			hi = Math.max(hi, x);
		}
		const r = hi - lo || 1;
		return y
			.map(
				(x, i) =>
					`${i ? 'L' : 'M'}${((i / Math.max(total - 1, 1)) * w).toFixed(1)} ${(h - 1 - ((x - lo) / r) * (h - 2)).toFixed(1)}`
			)
			.join(' ');
	}
	/** @param {number} s */
	const tone = (s) =>
		Math.abs(s) >= MOVED_A_LOT ? 'text-atai-critical' : Math.abs(s) >= MOVED ? 'text-atai-warning' : 'text-muted-foreground';
</script>

<div class={cn('flex flex-col gap-2', className)}>
	{#each groups as g (g.key)}
		<div class="flex flex-col gap-0.5">
			<div class="flex items-center gap-2">
				<span class="font-mono text-2xs text-muted-foreground uppercase">{g.label}</span>
				<span class="h-px flex-1 bg-border"></span>
			</div>
			{#each g.chans as c (c)}
				{@const m = CHANNEL_META[c]}
				{@const k = channels.indexOf(c)}
				{@const s = nppad.sigma(c)}
				<div class="grid grid-cols-[9.5rem_minmax(0,1fr)_5rem_3.5rem] items-center gap-3">
					<span class="truncate text-xs" title={c}>{m.label}</span>
					<svg viewBox="0 0 200 20" preserveAspectRatio="none" class="h-5 w-full" fill="none" aria-hidden="true">
						<path
							d={line(nppad.run.rows[k], !!m.log, 200, 20)}
							stroke="var(--plate-ink)"
							stroke-width="1"
							vector-effect="non-scaling-stroke"
						/>
					</svg>
					<span class="text-right font-mono text-xs tabular-nums"
						>{fmt(nppad.latest(c))} <span class="text-muted-foreground">{m.unit}</span></span
					>
					<span class="text-right font-mono text-2xs tabular-nums {tone(s)}"
						>{s >= 0 ? '+' : ''}{s.toFixed(2)}σ</span
					>
				</div>
			{/each}
		</div>
	{/each}
</div>
