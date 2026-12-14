<script lang="ts">
	import { resolve } from '$app/paths';
	import { bookChapters, tracks, type TrackUnit, type Track, type UnitLevel } from '#lib/book-map.js';
	import { drills } from '#lib/drill-state.svelte.js';
	import Layers from '@lucide/svelte/icons/layers';
	import Cpu from '@lucide/svelte/icons/cpu';
	import Shield from '@lucide/svelte/icons/shield';
	import Cloud from '@lucide/svelte/icons/cloud';
	import Terminal from '@lucide/svelte/icons/terminal';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Compass from '@lucide/svelte/icons/compass';
	import Database from '@lucide/svelte/icons/database';
	import Zap from '@lucide/svelte/icons/zap';
	import Network from '@lucide/svelte/icons/network';
	import Lock from '@lucide/svelte/icons/lock';
	import Server from '@lucide/svelte/icons/server';
	import SearchIcon from '@lucide/svelte/icons/search';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	const ICONS = {
		layers: Layers,
		cpu: Cpu,
		shield: Shield,
		cloud: Cloud,
		terminal: Terminal,
		sparkles: Sparkles,
		compass: Compass,
		database: Database,
		zap: Zap,
		network: Network,
		lock: Lock,
		server: Server
	};

	const units: TrackUnit[] = tracks.flatMap((t) => t.units);
	const sortedUnits = [...units].sort((a, b) => a.title.localeCompare(b.title));
	const LEVELS: { id: UnitLevel | 'all'; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'beginner', label: 'Beginner' },
		{ id: 'intermediate', label: 'Intermediate' },
		{ id: 'advanced', label: 'Advanced' }
	];

	let view = $state<'tracks' | 'units'>('tracks');
	let query = $state('');
	let level = $state<UnitLevel | 'all'>('all');

	const dueCount = $derived(drills.getDueQuestions().length);
	const readCount = $derived(drills.getChaptersRead().length);
	const allStats = $derived(drills.getAllStats());

	function unitHref(u: TrackUnit) {
		if (u.kind === 'chapter') return resolve('/chapters/[id]', { id: u.id });
		if (u.kind === 'deep-dive') return resolve('/deep-dives/[id]', { id: u.id });
		return resolve('/modules/[slug]', { slug: u.id });
	}

	function unitStats(u: TrackUnit) {
		let due = 0,
			answered = 0,
			weighted = 0;
		for (const slug of u.statsSlugs) {
			const t = drills.getTopicStats(slug);
			due += t.due;
			answered += t.answered;
			weighted += t.accuracy * t.answered;
		}
		return { due, answered, accuracy: answered ? Math.round(weighted / answered) : null };
	}

	function trackStats(t: Track) {
		let due = 0,
			started = 0,
			score = 0;
		for (const u of t.units) {
			const s = unitStats(u);
			due += s.due;
			if (s.answered) started++;
			score += s.accuracy ?? 0;
		}
		const pct = t.units.length ? Math.round(score / t.units.length) : 0;
		const total = t.units.reduce((n, u) => n + u.questionCount, 0);
		return { due, started, pct, total };
	}

	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return sortedUnits.filter(
			(u) =>
				(level === 'all' || u.level === level) &&
				(!q || `${u.title} ${u.summary} ${u.trackTitle} ${u.topics.join(' ')}`.toLowerCase().includes(q))
		);
	});

	function clearFilter() {
		query = '';
		level = 'all';
	}
</script>

<div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
	<div>
		<h1 class="text-3xl font-bold tracking-tight text-ink-12 sm:text-4xl">
			{view === 'tracks' ? 'Pick your track' : 'Pick a unit'}
		</h1>
		<p class="mt-1.5 text-sm text-ink-11">
			{view === 'tracks'
				? 'Choose what you want to get better at, then drill real scenarios and incidents.'
				: 'Know the basics already? Jump straight into caching, security, AWS, DevOps or AI.'}
		</p>
	</div>
	<div class="flex shrink-0 flex-wrap items-center gap-3 sm:justify-end">
		<span class="font-mono text-xs text-ink-10 tabular-nums"
			>{allStats.totalMastered} mastered · {readCount}/{bookChapters.length} book chapters</span
		>
		{#if dueCount > 0}
			<a href={resolve('/review')} class="btn-brand">Review due ({dueCount})<ArrowRight class="size-4" aria-hidden="true" /></a>
		{/if}
	</div>
</div>

<div class="mt-6 grid grid-cols-2 rounded-xl border border-ink-6 bg-ink-3 p-1" role="tablist" aria-label="Browse by">
	{#each [{ id: 'tracks', label: 'Tracks', n: tracks.length }, { id: 'units', label: 'Units', n: units.length }] as const as tab (tab.id)}
		{@const active = view === tab.id}
		<button
			type="button"
			role="tab"
			id="tab-{tab.id}"
			aria-selected={active}
			aria-controls="browse-panel"
			onclick={() => (view = tab.id)}
			class={active
				? 'min-h-11 select-none rounded-lg bg-raised py-2.5 text-sm font-semibold text-ink-12 shadow-xs'
				: 'min-h-11 select-none rounded-lg bg-transparent py-2.5 text-sm font-medium text-ink-11 hover:text-ink-12'}
		>
			{tab.label} <span class="font-mono text-xs text-ink-10 tabular-nums">{tab.n}</span>
		</button>
	{/each}
</div>

<div id="browse-panel" role="tabpanel" aria-labelledby="tab-{view}">
	{#if view === 'tracks'}
		<div class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each tracks as track (track.id)}
				{@const s = trackStats(track)}
				{@const Icon = ICONS[track.icon]}
				<article class="track-card relative flex flex-col p-5 {s.started > 0 ? 'border-brand-border' : ''}">
					<div class="flex items-start justify-between gap-3">
						<div class="min-w-0">
							<h2 class="text-lg font-semibold tracking-tight text-ink-12">{track.title}</h2>
							<p class="mt-1 font-mono text-2xs tracking-wide text-ink-10 uppercase">
								{track.level} · {track.units.length} units · {s.total} drills
							</p>
						</div>
						<span class="relative grid size-11 shrink-0 place-items-center rounded-xl bg-brand text-brand-on">
							<Icon class="size-5" aria-hidden="true" />
							{#if s.started > 0}
								<span class="absolute -top-1 -right-1 size-2.5 rounded-full bg-green-11 ring-2 ring-raised" aria-label="Started"></span>
							{/if}
						</span>
					</div>
					<p class="mt-3 text-sm leading-relaxed text-ink-11">{track.tagline}</p>
					<div class="mt-4 flex items-center gap-3">
						<div
							class="h-1.5 w-full overflow-hidden rounded-full bg-ink-5"
							role="progressbar"
							aria-label="{track.title} progress"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={s.pct}
						>
							<div class="h-full rounded-full bg-green-11" style="width: {s.pct}%"></div>
						</div>
						{#if s.due > 0}<span class="shrink-0 font-mono text-2xs text-red-11 tabular-nums">{s.due} due</span>{/if}
					</div>
					<a href={resolve('/tracks/[id]', { id: track.id })} class="btn-brand mt-4 w-full after:absolute after:inset-0"
						>{s.started > 0 ? 'Continue' : 'Explore track'}<ArrowRight class="size-4" aria-hidden="true" /></a
					>
				</article>
			{/each}
		</div>
	{:else}
		<div class="mt-5">
			<div class="relative">
				<SearchIcon class="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-10" aria-hidden="true" />
				<input
					type="search"
					bind:value={query}
					aria-label="Search units"
					placeholder="Search units, like caching, security, kubernetes…"
					class="h-12 w-full rounded-xl border border-ink-6 bg-raised pr-4 pl-10 text-base text-ink-12 outline-none placeholder:text-ink-10 focus:border-brand sm:h-11 sm:text-sm"
				/>
			</div>
			<div class="mt-3 flex flex-wrap gap-2" role="group" aria-label="Difficulty">
				{#each LEVELS as l (l.id)}
					<button
						type="button"
						aria-pressed={level === l.id}
						onclick={() => (level = l.id)}
						class={level === l.id
							? 'min-h-11 select-none rounded-full bg-brand px-4 py-1.5 text-xs font-semibold text-brand-on sm:min-h-8 sm:px-3.5'
							: 'min-h-11 select-none rounded-full border border-ink-6 bg-raised px-4 py-1.5 text-xs font-medium text-ink-11 hover:border-ink-7 hover:text-ink-12 sm:min-h-8 sm:px-3.5'}
						>{l.label}</button
					>
				{/each}
			</div>

			{#if filtered.length}
				<div class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each filtered as u (u.id)}
						{@const s = unitStats(u)}
						{@const Icon = ICONS[u.icon]}
						<a href={unitHref(u)} class="unit-card group flex min-h-16 items-center gap-3.5 px-4 py-3.5">
							<span class="grid size-10 shrink-0 place-items-center rounded-lg bg-brand text-brand-on">
								<Icon class="size-4" aria-hidden="true" />
							</span>
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-semibold text-ink-12 group-hover:text-brand-ink">{u.title}</p>
								<div class="mt-1 flex items-center gap-2 text-xs text-ink-10">
									<span class="shrink-0 rounded bg-brand-soft px-1.5 py-0.5 font-mono text-2xs font-semibold text-brand-ink uppercase"
										>{u.level}</span
									>
									<span class="truncate">{u.questionCount} drills · {u.trackTitle}</span>
								</div>
							</div>
							<div class="flex shrink-0 items-center gap-2">
								{#if s.due > 0}
									<span class="pill-red font-mono text-2xs uppercase">{s.due} due</span>
								{:else if s.accuracy !== null && s.accuracy >= 80}
									<span class="pill-green font-mono text-2xs uppercase">{s.accuracy}%</span>
								{:else if s.accuracy !== null}
									<span class="pill-green font-mono text-2xs uppercase">In progress</span>
								{/if}
								<ChevronRight
									class="size-4 text-ink-9 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-12"
									aria-hidden="true"
								/>
							</div>
						</a>
					{/each}
				</div>
			{:else}
				<div class="mt-5 rounded-xl border border-ink-6 bg-raised p-6 text-center">
					<p class="text-sm text-ink-11">No units match that search.</p>
					<button type="button" class="btn-tactile mt-4" onclick={clearFilter}>Clear filter</button>
				</div>
			{/if}
		</div>
	{/if}
</div>
