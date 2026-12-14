<script lang="ts">
	import { resolve } from '$app/paths';
	import type { TrackUnit } from '#lib/book-map.js';
	import { drills } from '#lib/drill-state.svelte.js';
	import { SITE_NAME } from '#lib/site.js';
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
	import Check from '@lucide/svelte/icons/check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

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

	const track = $derived(data.track);
	const Icon = $derived(ICONS[track.icon]);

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

	const stats = $derived(track.units.map((u) => unitStats(u)));
	const started = $derived(stats.filter((s) => s.answered > 0).length);
	const pct = $derived(
		track.units.length ? Math.round(stats.reduce((n, s) => n + (s.accuracy ?? 0), 0) / track.units.length) : 0
	);
	// Next: the first unit with reviews due, else the first not yet at 80%.
	const nextUnit = $derived(
		track.units.find((_, i) => stats[i].due > 0) ??
			track.units.find((_, i) => stats[i].accuracy === null || stats[i].accuracy! < 80) ??
			track.units[0]
	);
</script>

<svelte:head><title>{track.title} · {SITE_NAME}</title></svelte:head>

<a href={resolve('/')} class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline sm:min-h-0"
	>← Back to tracks</a
>

<section class="dot-grid mt-3 rounded-xl border border-ink-6 bg-raised p-5 sm:mt-4 sm:p-7">
	<div class="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
		<div class="flex items-start gap-4">
			<span class="grid size-12 shrink-0 place-items-center rounded-xl bg-brand text-brand-on">
				<Icon class="size-6" aria-hidden="true" />
			</span>
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-2">
					<h1 class="text-2xl font-bold tracking-tight text-ink-12 sm:text-3xl">{track.title}</h1>
					<span class="pill-sky font-mono text-2xs uppercase">{track.level}</span>
				</div>
				<p class="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-11">{track.tagline}</p>
				<div class="mt-4 flex items-center gap-3">
					<div
						class="h-1.5 w-48 overflow-hidden rounded-full bg-ink-5"
						role="progressbar"
						aria-label="Track progress"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={pct}
					>
						<div class="h-full rounded-full bg-green-11" style="width: {pct}%"></div>
					</div>
					<span class="font-mono text-xs text-ink-10 tabular-nums">{started}/{track.units.length} units started</span>
				</div>
			</div>
		</div>
		{#if nextUnit}
			<a href={unitHref(nextUnit)} class="btn-brand shrink-0 max-md:w-full"
				>{started > 0 ? 'Continue' : 'Start'} {nextUnit.title}<ArrowRight class="size-4" aria-hidden="true" /></a
			>
		{/if}
	</div>
</section>

<ol class="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
	{#each track.units as u, i (u.id)}
		{@const s = stats[i]}
		{@const read = u.kind === 'chapter' && drills.isChapterRead(u.id)}
		<li class="unit-card relative flex flex-col p-5">
			<div class="flex items-center gap-2">
				<span class="font-mono text-xs font-semibold text-brand-ink tabular-nums">Unit {String(u.number).padStart(2, '0')}</span>
				<span class="pill-sky font-mono text-2xs uppercase">{u.level}</span>
				{#if u.kind === 'chapter'}
					<button
						type="button"
						onclick={() => drills.toggleChapterRead(u.id)}
						aria-pressed={read}
						aria-label="Mark chapter {u.chapterNumber ?? ''} read in book"
						class="relative z-10 ml-auto max-md:min-h-11 max-md:px-3.5 {read
							? 'pill-green'
							: 'rounded-full border border-ink-6 bg-raised px-2.5 py-0.5 text-xs font-medium text-ink-11 transition-colors hover:border-ink-7 hover:text-ink-12'}"
					>
						{#if read}<Check class="size-3" aria-hidden="true" /> Read{:else}Mark read{/if}
					</button>
				{/if}
			</div>
			<h2 class="mt-2 text-lg font-bold tracking-tight text-ink-12">{u.title}</h2>

			<ol class="mt-3 border-t border-ink-5 text-sm">
				{#each u.topics.slice(0, 4) as topic, t (t)}
					<li class="flex items-center gap-3 border-b border-ink-5 py-2 text-ink-11">
						<span class="w-5 font-mono text-xs text-ink-10 tabular-nums">{t + 1}</span>
						<span class="min-w-0 flex-1 truncate">{topic}</span>
					</li>
				{/each}
				<li class="flex items-center gap-3 border-b border-ink-5 py-2 text-ink-11">
					<span class="w-5 font-mono text-xs text-ink-10 tabular-nums">{Math.min(u.topics.length, 4) + 1}</span>
					<span class="min-w-0 flex-1 truncate">{u.incidentLabel}</span>
					<span class="shrink-0 font-mono text-2xs font-semibold text-brand-ink uppercase">Incident</span>
				</li>
				<li class="flex items-center gap-3 py-2 text-ink-11">
					<span class="w-5 font-mono text-xs text-ink-10 tabular-nums">{Math.min(u.topics.length, 4) + 2}</span>
					<span class="min-w-0 flex-1 truncate">Checkpoint</span>
					<span class="shrink-0 font-mono text-2xs text-ink-10 uppercase">Drill</span>
				</li>
			</ol>

			<a href={unitHref(u)} class="group mt-auto flex items-center gap-3 pt-4 after:absolute after:inset-0">
				<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-5" aria-hidden="true">
					<div class="h-full rounded-full bg-green-11" style="width: {s.accuracy ?? 0}%"></div>
				</div>
				{#if s.due > 0}
					<span class="pill-red font-mono text-2xs uppercase">{s.due} due</span>
				{:else if s.accuracy !== null}
					<span class="pill-green font-mono text-2xs">{s.accuracy}%</span>
				{:else}
					<span class="inline-flex items-center gap-1 text-xs font-semibold text-brand-ink group-hover:underline"
						>Start drill<ArrowRight class="size-3.5" aria-hidden="true" /></span
					>
				{/if}
				<span class="sr-only">{u.title}</span>
			</a>
		</li>
	{/each}
</ol>
