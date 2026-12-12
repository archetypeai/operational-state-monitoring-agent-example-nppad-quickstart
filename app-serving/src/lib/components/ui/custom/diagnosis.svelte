<script>
	/**
	 * The agent's diagnosis for the latest window, the steam-generator side when it
	 * calls a tube rupture, and the truth once the run ends.
	 *
	 * - THE CALL is nppad/results and nothing else.
	 * - WHICH GENERATOR is a rule, not the model: the model knows "SG tube rupture"
	 *   (A and B merged), and the ruptured side is the one whose narrow-range level
	 *   has risen more since the accident started (prep/check_sg_side.py: 84 of 84
	 *   held-out runs from minute 2). Shown only when the agent calls SGTR.
	 * - THE TRUTH stays hidden until the run ends, or the viewer reveals it.
	 */
	import { Button } from '@archetypeai/ds-ui-svelte-console/primitives/button';
	import { Badge } from '@archetypeai/ds-ui-svelte-console/primitives/badge';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import { nppad } from '$lib/api/nppad.svelte.js';
	import {
		STATE_META,
		SOURCE_NAME,
		SG_RULE_MIN_S,
		sgSide,
		stateColor,
		stateLabel,
		fmt,
		clock
	} from '$lib/states.js';
	import { cn } from '$lib/utils';

	/** @type {{class?: string}} */
	let { class: className = '' } = $props();
	const r = $derived(nppad.run);
	const served = $derived(r.windows.filter((w) => w.served && !w.served.invalid));
	const latest = $derived(served.at(-1));
	const call = $derived(latest?.served?.state ?? null);
	const meta = $derived(call ? STATE_META[call] : null);
	/** how many windows in a row the latest call has held */
	const held = $derived.by(() => {
		let n = 0;
		for (let i = served.length - 1; i >= 0 && served[i].served?.state === call; i--) n++;
		return n;
	});

	const elapsed = $derived((void r.rows, nppad.elapsed));
	const dA = $derived((void r.rows, nppad.change('NSGA')));
	const dB = $derived((void r.rows, nppad.change('NSGB')));
	const side = $derived(elapsed >= SG_RULE_MIN_S ? sgSide(dA, dB) : null);

	const truth = $derived(nppad.status?.truth ?? null);
	const right = $derived(served.filter((w) => w.served?.state === truth?.state).length);
	const trueSide = $derived(
		truth?.source === 'SGATR' ? 'A' : truth?.source === 'SGBTR' ? 'B' : null
	);
	/** @param {number} v */
	const signed = (v) => `${v >= 0 ? '+' : ''}${fmt(v)}`;
</script>

<div class={cn('flex min-h-0 flex-col gap-4 overflow-y-auto', className)}>
	<section class="flex flex-col gap-1">
		<span class="font-mono text-2xs text-muted-foreground uppercase">The agent calls</span>
		{#if meta && call}
			<div class="flex items-baseline gap-3">
				<span class="text-3xl font-medium" style="color: {stateColor(call)}">{meta.label}</span>
				<span class="text-lg">{meta.name}</span>
			</div>
			<p class="text-sm text-muted-foreground">
				{meta.what}. p {(latest?.served?.p[call] ?? 0).toFixed(2)}; held {held}
				{held === 1 ? 'window' : 'windows'} ({clock(held * 160)} of plant time).
			</p>
		{:else}
			<p class="text-sm text-muted-foreground">
				{nppad.agent?.phase === 'running'
					? 'No call yet: the first answer comes after the first 160 s window.'
					: `The agent is ${nppad.agent?.phase ?? 'not connected'}.`}
			</p>
		{/if}
	</section>

	<section class="flex flex-col gap-1 rounded-md border border-border p-3 {call === 'SGTR' ? '' : 'opacity-60'}">
		<span class="font-mono text-2xs text-muted-foreground uppercase">Which steam generator</span>
		{#if call === 'SGTR'}
			{#if side}
				<span class="text-lg">
					SG <span class="font-medium" style="color: {stateColor('SGTR')}">{side}</span> is the ruptured
					one
				</span>
			{:else}
				<span class="text-sm">Too early to tell: the levels have not separated yet (2 min).</span>
			{/if}
		{:else}
			<span class="text-sm text-muted-foreground">Applies when the agent calls SGTR.</span>
		{/if}
		<p class="font-mono text-xs text-muted-foreground tabular-nums">
			level change since the start: SG A {signed(dA)} % · SG B {signed(dB)} %
		</p>
		<p class="text-2xs text-muted-foreground">
			A rule, not the model: the ruptured generator's narrow-range level rises more. Right on 84 of
			84 held-out runs from minute 2.
		</p>
	</section>

	<section class="flex flex-col gap-1 rounded-md border border-border p-3">
		<span class="font-mono text-2xs text-muted-foreground uppercase">What it really was</span>
		{#if truth}
			{@const tm = STATE_META[truth.state]}
			<div class="flex flex-wrap items-baseline gap-x-3">
				<span class="text-lg font-medium" style="color: {stateColor(truth.state)}">{tm?.label}</span>
				<span>
					{tm?.name}{SOURCE_NAME[truth.source] ? `, ${SOURCE_NAME[truth.source]}` : ''}
				</span>
				<span class="font-mono text-xs text-muted-foreground"
					>severity {truth.severity} {tm?.severity}</span
				>
			</div>
			<div class="flex flex-wrap items-center gap-2 text-sm">
				{#if call}
					<Badge variant="status" class={call === truth.state ? 'text-atai-good' : 'text-atai-critical'}>
						latest call {call === truth.state ? 'right' : `wrong (${stateLabel(call)})`}
					</Badge>
				{/if}
				<span class="text-muted-foreground">
					{right} of {served.length} windows called {tm?.label}
				</span>
				{#if trueSide && side}
					<Badge variant="status" class={side === trueSide ? 'text-atai-good' : 'text-atai-critical'}>
						side {side === trueSide ? 'right' : 'wrong'}
					</Badge>
				{/if}
			</div>
		{:else}
			<div class="flex items-center gap-3">
				<span class="text-sm text-muted-foreground">Hidden until the run ends, as a crew wouldn't know.</span>
				<Button variant="outline" size="sm" disabled={!nppad.connected} onclick={() => nppad.reveal()}>
					<EyeIcon aria-hidden="true" />Reveal
				</Button>
			</div>
		{/if}
	</section>
</div>
