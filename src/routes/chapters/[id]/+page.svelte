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
	<div class="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
			<a class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline sm:min-h-0" href={resolve('/')}
				>← Back to tracks</a
			>
			{#if trackUnit}
				<a
					class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-11 hover:text-ink-12 sm:min-h-0"
					href={resolve('/tracks/[id]', { id: trackUnit.trackId })}>{trackUnit.trackTitle}</a
				>
			{/if}
			<span class="pill-brand tabular-nums">Ch. {data.chapter.number} / {bookChapters.length}</span>
		</div>
		<button
			type="button"
			aria-pressed={read}
			onclick={() => drills.toggleChapterRead(data.chapter.id)}
			class={read ? 'pill-green inline-flex min-h-11 items-center gap-1.5 px-3.5 sm:min-h-0 sm:px-2.5' : 'btn-tactile'}
		>
			{#if read}<Check class="size-3.5" aria-hidden="true" />{/if}Read in book
		</button>
	</div>
	<h1 class="mt-3 text-2xl font-semibold tracking-tight text-ink-12 sm:mt-4 sm:text-3xl">{data.chapter.title}</h1>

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
