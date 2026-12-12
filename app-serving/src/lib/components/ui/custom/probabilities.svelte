<script>
	/**
	 * The latest window's ten probabilities: the share of its 15 nearest library
	 * windows in each state. 0.6 against 0.4 is a near-tie.
	 */
	import { nppad } from '$lib/api/nppad.svelte.js';
	import { STATES, STATE_META } from '$lib/states.js';

	const latest = $derived(nppad.run.windows.findLast((w) => w.served && !w.served.invalid));
</script>

<div class="grid grid-cols-2 gap-x-6 gap-y-1">
	{#each STATES as s (s)}
		{@const p = latest?.served?.p[s] ?? 0}
		<div class="grid grid-cols-[3.25rem_minmax(0,1fr)_2.5rem] items-center gap-2" title={STATE_META[s].name}>
			<span class="font-mono text-xs {latest?.served?.state === s ? 'text-foreground' : 'text-muted-foreground'}"
				>{STATE_META[s].label}</span
			>
			<div class="h-1.5 overflow-hidden rounded-full bg-muted">
				<div class="h-full rounded-full" style="width: {p * 100}%; background: {STATE_META[s].color}"></div>
			</div>
			<span class="text-right font-mono text-xs tabular-nums">{p.toFixed(2)}</span>
		</div>
	{/each}
</div>
