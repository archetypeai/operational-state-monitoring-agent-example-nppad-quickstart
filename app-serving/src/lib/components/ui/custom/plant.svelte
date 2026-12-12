<script>
	/**
	 * The plant, drawn as a two-loop PWR: inside the containment the reactor, the
	 * pressurizer, two steam generators and the sump; outside it the steam line, the
	 * turbine and condenser, the auxiliary building and the refuelling water tank (RWST).
	 *
	 * Each part is tinted by how far ITS OWN channels have moved since the accident
	 * started, in the library's standard deviations: under 0.25 σ untinted, then two
	 * steps. It answers "where is the plant changing", and the channel list below
	 * answers "which instrument".
	 *
	 * WHAT THE TINT IS NOT: the agent's reasoning. The agent embeds the whole 160 s
	 * window of all twelve channels and compares it with its library; it says nothing
	 * about which channel decided the call. A part can glow while the call is
	 * something else, and that disagreement is worth seeing rather than hiding.
	 */
	import { nppad } from '$lib/api/nppad.svelte.js';
	import { UNITS, unitChannels, MOVED, MOVED_A_LOT } from '$lib/states.js';
	import { cn } from '$lib/utils';

	/** @type {{class?: string}} */
	let { class: className = '' } = $props();

	/** The largest move among a part's channels, in σ. @param {string} key */
	const moved = (key) => {
		void nppad.run.rows; // re-run when rows arrive
		return Math.max(0, ...unitChannels(key).map((c) => Math.abs(nppad.sigma(c))));
	};
	const levels = $derived(Object.fromEntries(Object.keys(UNITS).map((k) => [k, moved(k)])));
	/** @param {string} key */
	const fill = (key) =>
		levels[key] >= MOVED_A_LOT
			? 'color-mix(in oklch, var(--color-atai-critical) 30%, transparent)'
			: levels[key] >= MOVED
				? 'color-mix(in oklch, var(--color-atai-warning) 26%, transparent)'
				: 'transparent';
	/** @param {string} key */
	const edge = (key) =>
		levels[key] >= MOVED_A_LOT
			? 'var(--color-atai-critical)'
			: levels[key] >= MOVED
				? 'var(--color-atai-warning)'
				: 'var(--plate-ink)';
	/** @param {string} key */
	const tip = (key) => `${UNITS[key].label}: ${levels[key].toFixed(2)} σ since the start`;
</script>

<div class={cn('flex min-h-0 flex-col items-center justify-center', className)}>
	<svg
		viewBox="0 0 640 290"
		class="h-full max-h-72 w-full"
		fill="none"
		stroke-width="1.25"
		role="img"
		aria-label="The plant, each part tinted by how far its instruments have moved since the accident started"
	>
		<!-- containment building, with its sump -->
		<g>
			<title>{tip('rb')}</title>
			<path
				d="M 24 272 V 110 A 166 96 0 0 1 356 110 V 272 Z"
				fill={fill('rb')}
				stroke={edge('rb')}
			/>
			<path d="M 140 272 V 258 H 240 V 272" stroke={edge('rb')} />
			<text x="190" y="284" text-anchor="middle" class="fill-muted-foreground text-2xs">sump</text>
		</g>
		<text x="36" y="262" class="fill-muted-foreground text-2xs">Containment</text>

		<!-- reactor coolant loops: vessel to each SG -->
		<path d="M 168 168 H 250 M 168 200 H 250" stroke="var(--plate-detail)" />
		<path d="M 250 150 V 120 H 318 V 150" stroke="var(--plate-detail)" />
		<path d="M 136 150 V 120 H 108 V 132" stroke="var(--plate-detail)" />

		<!-- reactor vessel -->
		<g>
			<title>{tip('core')}</title>
			<rect x="104" y="140" width="64" height="96" rx="30" fill={fill('core')} stroke={edge('core')} />
			{#each [0, 1, 2, 3] as i (i)}
				<line x1={120 + i * 11} y1="176" x2={120 + i * 11} y2="218" stroke="var(--plate-detail)" />
			{/each}
			<text x="136" y="252" text-anchor="middle" class="fill-muted-foreground text-2xs">Reactor</text>
		</g>

		<!-- pressurizer -->
		<g>
			<title>{tip('pzr')}</title>
			<rect x="88" y="66" width="40" height="66" rx="18" fill={fill('pzr')} stroke={edge('pzr')} />
			<text x="108" y="58" text-anchor="middle" class="fill-muted-foreground text-2xs">Pressurizer</text>
		</g>

		<!-- steam generators -->
		{#each [['sga', 228, 'SG A'], ['sgb', 296, 'SG B']] as [key, x, label] (key)}
			<g>
				<title>{tip(String(key))}</title>
				<rect
					x={Number(x)}
					y="96"
					width="44"
					height="140"
					rx="20"
					fill={fill(String(key))}
					stroke={edge(String(key))}
				/>
				<path
					d="M {Number(x) + 12} 236 V 150 Q {Number(x) + 22} 136 {Number(x) + 32} 150 V 236"
					stroke="var(--plate-detail)"
				/>
				<text x={Number(x) + 22} y="252" text-anchor="middle" class="fill-muted-foreground text-2xs"
					>{label}</text
				>
			</g>
		{/each}

		<!-- steam line out of containment to the turbine -->
		<g>
			<title>{tip('steam')}</title>
			<path d="M 250 96 V 74 H 318 V 96 M 284 74 V 40 H 470 V 70" stroke={edge('steam')} stroke-width="2.5" />
			<text x="384" y="34" text-anchor="middle" class="fill-muted-foreground text-2xs">Steam line</text>
		</g>

		<!-- turbine and generator -->
		<g>
			<title>{tip('turbine')}</title>
			<path d="M 430 70 L 510 70 L 530 120 L 410 120 Z" fill={fill('turbine')} stroke={edge('turbine')} />
			<line x1="530" y1="95" x2="556" y2="95" stroke="var(--plate-detail)" />
			<circle cx="572" cy="95" r="16" stroke="var(--plate-detail)" />
			<text x="470" y="62" text-anchor="middle" class="fill-muted-foreground text-2xs">Turbine</text>
		</g>

		<!-- condenser, and the feedwater back to the SGs -->
		<g>
			<title>{tip('condenser')}</title>
			<rect x="420" y="140" width="100" height="44" rx="4" fill={fill('condenser')} stroke={edge('condenser')} />
			<path d="M 440 152 H 500 M 440 162 H 500 M 440 172 H 500" stroke="var(--plate-detail)" />
			<text x="470" y="198" text-anchor="middle" class="fill-muted-foreground text-2xs">Condenser</text>
		</g>
		<line x1="470" y1="120" x2="470" y2="140" stroke="var(--plate-detail)" />
		<path d="M 420 172 H 380 V 220 H 340" stroke="var(--plate-detail)" stroke-dasharray="4 3" />

		<!-- auxiliary building (letdown, charging) -->
		<g>
			<title>{tip('aux')}</title>
			<rect x="560" y="140" width="64" height="56" rx="2" fill={fill('aux')} stroke={edge('aux')} />
			<text x="592" y="210" text-anchor="middle" class="fill-muted-foreground text-2xs">Aux bldg</text>
		</g>
		<path d="M 168 226 H 200 V 278 H 592 V 196" stroke="var(--plate-detail)" stroke-dasharray="4 3" />

		<!-- refuelling water storage tank, feeding safety injection -->
		<g>
			<title>{tip('rwst')}</title>
			<rect x="400" y="218" width="64" height="48" rx="8" fill={fill('rwst')} stroke={edge('rwst')} />
			<text x="432" y="246" text-anchor="middle" class="fill-muted-foreground text-2xs">RWST</text>
		</g>
		<path d="M 400 242 H 356" stroke="var(--plate-detail)" />
	</svg>
	<div class="flex items-center gap-4 text-2xs text-muted-foreground">
		<span>Change since the accident started:</span>
		<span class="flex items-center gap-1"
			><span class="size-2 rounded-sm border border-plate-ink"></span>under {MOVED} σ</span
		>
		<span class="flex items-center gap-1"
			><span class="size-2 rounded-sm bg-atai-warning/40"></span>{MOVED}–{MOVED_A_LOT} σ</span
		>
		<span class="flex items-center gap-1"
			><span class="size-2 rounded-sm bg-atai-critical/50"></span>over {MOVED_A_LOT} σ</span
		>
	</div>
</div>
