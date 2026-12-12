<script>
	/**
	 * What the agent produces: the accident it calls for each window, from
	 * nppad/results and nothing else.
	 *
	 *   body        the diagnosis (with the SG side and the truth), the embedding
	 *               space, or the log of changes
	 *   Diagnosis   the latest call's ten probabilities, the run's timeline, totals
	 */
	import Pane from '$lib/components/ui/patterns/pane/index.js';
	import { Badge } from '@archetypeai/ds-ui-svelte-console/primitives/badge';
	import { Separator } from '@archetypeai/ds-ui-svelte-console/primitives/separator';
	import * as Tabs from '@archetypeai/ds-ui-svelte-console/primitives/tabs';
	import * as Tooltip from '@archetypeai/ds-ui-svelte-console/primitives/tooltip';
	import CircleArrowDownIcon from '@lucide/svelte/icons/circle-arrow-down';
	import StethoscopeIcon from '@lucide/svelte/icons/stethoscope';
	import ScatterChartIcon from '@lucide/svelte/icons/chart-scatter';
	import ListIcon from '@lucide/svelte/icons/list';
	import { nppad } from '$lib/api/nppad.svelte.js';
	import { stateColor, stateLabel } from '$lib/states.js';
	import Diagnosis from './diagnosis.svelte';
	import EmbeddingSpace from './embedding-space.svelte';
	import StateLog from './state-log.svelte';
	import Probabilities from './probabilities.svelte';
	import StateTimeline from './state-timeline.svelte';
	import RunControls from './run-controls.svelte';

	/** @type {{settingsOpen?: boolean, class?: string}} */
	let { settingsOpen = $bindable(false), class: className = '' } = $props();

	let view = $state('diagnosis');
	const r = $derived(nppad.run);
	const latest = $derived(r.windows.findLast((w) => w.served && !w.served.invalid));
	const perWindow = $derived(
		r.latency.length ? [...r.latency].sort((a, b) => a - b)[Math.floor(r.latency.length / 2)] : null
	);
	const totals = $derived([
		{ label: 'Windows', value: r.served.toLocaleString() },
		{ label: 'Invalid', value: String(r.invalid) },
		{ label: 'Per window', value: perWindow == null ? '—' : `${Math.round(perWindow)} ms` }
	]);
</script>

<Tabs.Root bind:value={view} class="flex min-h-0 flex-col {className}">
	<Pane
		variant="panel"
		title="OSM Agent"
		icon={CircleArrowDownIcon}
		subtitle="Omega 1.5 + kNN, k 15 · cosine · 10 accident states · Archetype AI platform, agent serving"
		class="relative min-h-0 flex-1"
	>
		{#snippet titleAfter()}
			<Tooltip.Root>
				<Tooltip.Trigger variant="info" aria-label="About the agent" />
				<Tooltip.Content class="max-w-xs">
					The tested model, served: each 160 s window goes to a serving agent on the platform, which
					embeds it with Omega and calls the accident of its 15 nearest library windows. The
					probabilities are their shares. On the held-out test runs it scored macro-F1 0.76; on the
					delivery runs replayed here, 0.79.
				</Tooltip.Content>
			</Tooltip.Root>
		{/snippet}
		{#snippet actions()}
			<Tabs.List variant="segmented">
				<Tabs.Trigger value="diagnosis" variant="icon" title="Diagnosis" aria-label="Diagnosis"
					><StethoscopeIcon /></Tabs.Trigger
				>
				<Tabs.Trigger value="embedding" variant="icon" title="Embedding space" aria-label="Embedding space"
					><ScatterChartIcon /></Tabs.Trigger
				>
				<Tabs.Trigger value="log" variant="icon" title="State changes" aria-label="State changes"
					><ListIcon /></Tabs.Trigger
				>
			</Tabs.List>
		{/snippet}

		<div class="flex min-h-0 flex-1 flex-col overflow-hidden">
			<Tabs.Content value="diagnosis" class="flex min-h-0 flex-1 flex-col p-4"
				><Diagnosis class="flex-1" /></Tabs.Content
			>
			<Tabs.Content value="embedding" class="flex min-h-0 flex-1 flex-col p-4"
				><EmbeddingSpace class="flex-1" /></Tabs.Content
			>
			<Tabs.Content value="log" class="flex min-h-0 flex-1 flex-col p-4"
				><StateLog class="flex-1" /></Tabs.Content
			>

			<Separator />

			<Pane title="Probabilities" class="shrink-0">
				{#snippet actions()}
					{#if latest}
						<Badge variant="status" class="transition-none" style="color: {stateColor(latest.served?.state)}"
							>{stateLabel(latest.served?.state)}</Badge
						>
					{:else}
						<Badge variant="status" class="text-muted-foreground"
							>{nppad.agent?.phase === 'running' ? 'Awaiting' : (nppad.agent?.phase ?? 'No agent')}</Badge
						>
					{/if}
				{/snippet}
				<Probabilities />
				<div class="pt-2"><StateTimeline /></div>
				<div class="grid grid-cols-3 gap-x-6 gap-y-1 pt-2 pr-96">
					{#each totals as t (t.label)}
						<div class="flex flex-col">
							<span class="font-mono text-2xs text-muted-foreground uppercase">{t.label}</span>
							<span class="font-mono text-sm tabular-nums">{t.value}</span>
						</div>
					{/each}
				</div>
			</Pane>
		</div>

		<div class="absolute right-4 bottom-4 z-10">
			<RunControls bind:settingsOpen />
		</div>
	</Pane>
</Tabs.Root>
