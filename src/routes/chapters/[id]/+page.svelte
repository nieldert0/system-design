<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import Check from '@lucide/svelte/icons/check';
	import { bookChapters, findTrackUnit } from '#lib/book-map.js';
	import { SITE_NAME } from '#lib/site.js';
	import { drills } from '#lib/drill-state.svelte.js';
	import DrillSession from '#lib/components/DrillSession.svelte';
	import QuickRecapDrawer from '#lib/components/QuickRecapDrawer.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const trackUnit = $derived(findTrackUnit(data.chapter.id));

	let openFor = $state<string | null>(null);
	const recapOpen = $derived(openFor === data.chapter.id);

	async function openRecap() {
		openFor = data.chapter.id;
		await tick();
		document.getElementById('quick-recap')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}

	function toggleRecap() {
		openFor = recapOpen ? null : data.chapter.id;
	}

	const read = $derived(drills.isChapterRead(data.chapter.id));
</script>

<svelte:head><title>Ch. {data.chapter.number}: {data.chapter.title} · {SITE_NAME}</title></svelte:head>

<article class="mx-auto max-w-3xl">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-3">
			<a class="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline max-md:py-3" href={resolve('/')}
				>← Back to tracks</a
			>
			{#if trackUnit}
				<a
					class="inline-flex items-center gap-1.5 text-sm font-medium text-ink-11 hover:text-ink-12 max-md:py-3"
					href={resolve('/tracks/[id]', { id: trackUnit.trackId })}>{trackUnit.trackTitle}</a
				>
			{/if}
			<span class="pill-brand tabular-nums">Ch. {data.chapter.number} / {bookChapters.length}</span>
		</div>
		<button
			type="button"
			aria-pressed={read}
			onclick={() => drills.toggleChapterRead(data.chapter.id)}
			class={read ? 'pill-green inline-flex items-center gap-1.5 max-md:min-h-11' : 'btn-tactile'}
		>
			{#if read}<Check class="size-3.5" aria-hidden="true" />{/if}Read in book
		</button>
	</div>
	<h1 class="mt-4 text-2xl font-semibold tracking-tight text-ink-12 sm:text-3xl">{data.chapter.title}</h1>

	{#key data.chapter.id}
		<DrillSession
			questions={data.questions}
			title={data.chapter.title}
			eyebrow={`Chapter ${data.chapter.number}`}
			recap={data.recap}
			onOpenRecap={openRecap}
			nextHref={data.nextChapter ? resolve('/chapters/[id]', { id: data.nextChapter.id }) : resolve('/')}
			nextLabel={data.nextChapter ? `Ch. ${data.nextChapter.number}: ${data.nextChapter.title}` : 'All tracks'}
		/>
	{/key}

	<QuickRecapDrawer
		open={recapOpen}
		ontoggle={toggleRecap}
		slugs={data.chapter.slugs}
		title={data.chapter.title}
		recap={data.recap}
	/>
</article>
