<script>
	/**
	 * Run / pause the replay, move on to the next run, and the settings, in the
	 * output panel's corner as the sibling monitors place them. The buttons drive the
	 * replayer: the agent answers whatever arrives.
	 */
	import { Button } from '@archetypeai/ds-ui-svelte-console/primitives/button';
	import PlayIcon from '@lucide/svelte/icons/play';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import SkipForwardIcon from '@lucide/svelte/icons/skip-forward';
	import Settings2Icon from '@lucide/svelte/icons/settings-2';
	import { nppad } from '$lib/api/nppad.svelte.js';

	/** @type {{settingsOpen?: boolean}} */
	let { settingsOpen = $bindable(false) } = $props();
	const st = $derived(nppad.status);
	const playing = $derived(st?.playing === true);
	const ended = $derived(st?.ended === true);
</script>

<div class="flex items-center gap-2">
	<Button
		disabled={!nppad.connected || !st}
		onclick={() => (ended ? nppad.restart() : playing ? nppad.pause() : nppad.play())}
	>
		{#if ended}<RotateCcwIcon aria-hidden="true" />Replay run{:else if playing}<PauseIcon
				aria-hidden="true"
			/>Pause agent{:else}<PlayIcon aria-hidden="true" />Run agent{/if}
	</Button>
	<Button variant="outline" disabled={!nppad.connected || !st} onclick={() => nppad.next()}>
		<SkipForwardIcon aria-hidden="true" />Next run
	</Button>
	<Button variant="outline" size="icon" aria-label="Settings" onclick={() => (settingsOpen = !settingsOpen)}>
		<Settings2Icon aria-hidden="true" />
	</Button>
</div>
