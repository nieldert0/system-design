<script lang="ts">
	import { resolve } from '$app/paths';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { moduleNeighbours, moduleProgress } from '#lib/course.js';
	import { sectionIcon } from '#lib/icons.js';
	import { dueLessons, lessonDone, lessonStatus } from '#lib/lesson-status.svelte.js';
	import { SITE_NAME } from '#lib/site.js';
	import LessonStatus from '#lib/components/LessonStatus.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const section = $derived(data.section);
	const Icon = $derived(sectionIcon(section.slug));
	const nav = $derived(moduleNeighbours(section.slug));
	const p = $derived(moduleProgress(section, lessonDone));
	const due = $derived(dueLessons());
	const href = (slug: string) => resolve('/modules/[slug]', { slug });
	const moduleHref = (slug: string) => resolve('/modules/[slug=section]', { slug });
</script>

<svelte:head><title>{section.title} · {SITE_NAME}</title></svelte:head>

<article class="max-w-[68ch]">
	<p class="flex items-center gap-1.5 text-sm text-ink-11">
		<Icon class="size-4" aria-hidden="true" />Module {nav.number} of {nav.count}
	</p>
	<h1 class="mt-3 text-3xl tracking-tight text-ink-12">{section.title}</h1>
	<p class="mt-3 text-base text-ink-11">{section.summary}</p>

	<div class="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-raised p-4 shadow-card">
		<p class="min-w-0 flex-1 text-sm text-ink-11">
			{#if p.complete}
				<span class="text-green-11">Module complete.</span> All {p.total} lessons done.
			{:else}
				<span class="tabular-nums">{p.done} of {p.total}</span> lessons done{#if p.done && p.next}<span class="block text-ink-12"
						>Next: {p.next.title}</span
					>{/if}
			{/if}
		</p>
		{#if p.next}
			<a
				href={href(p.next.slug)}
				class="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>{p.done ? 'Continue' : 'Start module'}<ArrowRight class="size-4" aria-hidden="true" /></a
			>
		{:else if nav.next}
			<a
				href={moduleHref(nav.next.slug)}
				class="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>Next module: {nav.next.title}<ArrowRight class="size-4" aria-hidden="true" /></a
			>
		{/if}
	</div>

	<h2 class="mt-12 text-xl text-ink-12">Lessons</h2>
	<ol class="mt-3 flex flex-col divide-y divide-ink-6 text-sm">
		{#each section.modules as lesson, i (lesson.slug)}
			<li>
				<a href={href(lesson.slug)} class="flex min-h-11 items-center gap-3 py-2 text-ink-12 hover:underline hover:underline-offset-2">
					<span class="w-5 shrink-0 font-mono text-xs tabular-nums text-ink-11">{i + 1}</span>
					<span class="flex-1">{lesson.title}</span>
					<LessonStatus status={lessonStatus(lesson.slug, due)} />
				</a>
			</li>
		{/each}
	</ol>

	<nav aria-label="Previous and next module" class="mt-12 flex justify-between gap-4 text-sm">
		<div>
			{#if nav.prev}<span class="flex items-center gap-1 text-xs text-ink-11"><ArrowLeft class="size-3.5" aria-hidden="true" />Previous module</span
				><a class="underline underline-offset-2" href={moduleHref(nav.prev.slug)}>{nav.prev.title}</a>{/if}
		</div>
		<div class="text-right">
			{#if nav.next}<span class="flex items-center justify-end gap-1 text-xs text-ink-11">Next module<ArrowRight class="size-3.5" aria-hidden="true" /></span
				><a class="underline underline-offset-2" href={moduleHref(nav.next.slug)}>{nav.next.title}</a>{/if}
		</div>
	</nav>
</article>
