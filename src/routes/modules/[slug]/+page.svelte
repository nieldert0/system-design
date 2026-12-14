<script lang="ts">
	import { setContext, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { SITE_NAME } from '#lib/site.js';
	import { findTrackUnit } from '#lib/book-map.js';
	import DrillSession from '#lib/components/DrillSession.svelte';
	import QuickRecapDrawer from '#lib/components/QuickRecapDrawer.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const trackUnit = $derived(findTrackUnit(data.slug));
	// Source chips and terms inside the full reference notes read these.
	setContext('sources', () => data.meta?.sources ?? []);
	setContext('module-slug', () => data.slug);
	// Glossary terms: the first <Term> per id in this topic claims the underline.
	let seen = new Set<string>();
	let seenFor = '';
	setContext('glossary-claim', (id: string) => {
		if (seenFor !== data.slug) [seen, seenFor] = [new Set(), data.slug];
		const first = !seen.has(id);
		seen.add(id);
		return first;
	});

	let openFor = $state<string | null>(null);
	const recapOpen = $derived(openFor === data.slug);

	async function openRecap() {
		openFor = data.slug;
		await tick();
		document.getElementById('quick-recap')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}

	function toggleRecap() {
		openFor = recapOpen ? null : data.slug;
	}
</script>

<svelte:head><title>{data.title} · {SITE_NAME}</title></svelte:head>

<article class="mx-auto max-w-3xl">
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
		<span class="pill-sky">{data.sectionTitle}</span>
	</div>
	<h1 class="mt-3 text-2xl font-semibold tracking-tight text-ink-12 sm:mt-4 sm:text-3xl">{data.title}</h1>

	{#key data.slug}
		<DrillSession
			questions={data.questions}
			title={data.title}
			eyebrow={data.sectionTitle}
			recap={data.recap}
			onOpenRecap={openRecap}
			nextHref={resolve('/')}
			nextLabel="Back to tracks"
		/>
	{/key}

	<QuickRecapDrawer
		open={recapOpen}
		ontoggle={toggleRecap}
		slug={data.slug}
		title={data.title}
		recap={data.recap}
		docComponent={data.docComponent}
	/>
</article>
