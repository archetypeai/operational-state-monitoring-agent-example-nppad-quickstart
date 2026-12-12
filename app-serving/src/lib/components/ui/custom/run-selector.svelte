<script>
	/**
	 * Which delivery run is replayed. It says "RUN 037", never the accident: the run
	 * numbers are a seeded shuffle of the 121 delivery runs, so the list carries no
	 * hint, and the truth is shown only when the run ends or the viewer asks.
	 */
	import * as Select from '@archetypeai/ds-ui-svelte-console/primitives/select';
	import { nppad } from '$lib/api/nppad.svelte.js';

	const st = $derived(nppad.status);
	const runs = $derived(st?.runs ?? []);
</script>

<Select.Root
	type="single"
	value={String(st?.run ?? '')}
	onValueChange={(/** @type {string} */ v) => v && nppad.select(Number(v))}
	disabled={!nppad.connected || !runs.length}
>
	<Select.Trigger size="sm" typography="mono" aria-label="Run">{st?.runName ?? 'no run'}</Select.Trigger>
	<Select.Content class="max-h-80">
		{#each runs as r (r.id)}
			<Select.Item value={String(r.id)} label={r.name} typography="mono">{r.name}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
