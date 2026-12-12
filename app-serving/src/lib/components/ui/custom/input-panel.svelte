<script>
	/**
	 * What goes into the agent: one accident run from the delivery (runs the model
	 * never saw), replayed in plant time, a 160 s window at a time.
	 */
	import Pane from '$lib/components/ui/patterns/pane/index.js';
	import * as Tooltip from '@archetypeai/ds-ui-svelte-console/primitives/tooltip';
	import { Progress } from '@archetypeai/ds-ui-svelte-console/primitives/progress';
	import CircleArrowUpIcon from '@lucide/svelte/icons/circle-arrow-up';
	import { nppad } from '$lib/api/nppad.svelte.js';
	import { clock } from '$lib/states.js';
	import RunSelector from './run-selector.svelte';
	import Plant from './plant.svelte';
	import ChannelGrid from './channel-grid.svelte';

	/** @type {{class?: string}} */
	let { class: className = '' } = $props();
	const st = $derived(nppad.status);
	const secs = $derived((st?.window ?? 16) * (st?.rowSeconds ?? 10));
	const pace = $derived(
		!st
			? ''
			: st.waiting === 'the agent'
				? 'waiting for the agent'
				: !st.playing
					? st.ended
						? 'ended'
						: 'paused'
					: st.speed === 'max'
						? 'as fast as the agent answers'
						: `${st.speed}× plant time${st.throttled ? ', held by the agent' : ''}`
	);
</script>

<Pane
	variant="panel"
	title="Input"
	icon={CircleArrowUpIcon}
	subtitle="NPPAD · PCTRAN two-loop PWR · 12 control-room channels, a row every 10 s"
	class={className}
>
	{#snippet actions()}
		<RunSelector />
	{/snippet}

	<div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
		<Pane title="Plant" class="shrink-0">
			{#snippet titleAfter()}
				<Tooltip.Root>
					<Tooltip.Trigger variant="info" aria-label="About the plant drawing" />
					<Tooltip.Content class="max-w-xs">
						Each part is tinted by how far its own instruments have moved since the accident
						started. It is not the agent's reasoning: the agent judges each 160 s window of all
						twelve channels at once.
					</Tooltip.Content>
				</Tooltip.Root>
			{/snippet}
			<Plant />
		</Pane>

		<Pane title="Instruments" class="shrink-0 border-t border-border">
			{#snippet titleAfter()}
				<Tooltip.Root>
					<Tooltip.Trigger variant="info" aria-label="About the instruments" />
					<Tooltip.Content class="max-w-xs">
						The twelve channels the agent is given, in their own units. The agent gets each 16-row
						window z-scored with its library's statistics. σ is the change since the accident
						started, in those statistics' standard deviations.
					</Tooltip.Content>
				</Tooltip.Root>
			{/snippet}
			<ChannelGrid />
		</Pane>
	</div>

	<Pane title="Run" class="shrink-0 border-t border-border">
		<div class="flex items-center gap-4">
			<span class="shrink-0 font-mono text-sm tabular-nums">
				{clock((st?.index ?? 0) * secs)}
				<span class="text-muted-foreground">/ {clock((st?.total ?? 0) * secs)}</span>
			</span>
			<Progress
				value={st?.total ? (100 * st.index) / st.total : 0}
				size="sm"
				class="flex-1"
				aria-label="Position in the run"
			/>
			<span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
				window {st?.index ?? 0} of {st?.total ?? 0}
			</span>
		</div>
		<p class="text-xs text-muted-foreground">plant time since the accident started · {pace}</p>
	</Pane>
</Pane>
