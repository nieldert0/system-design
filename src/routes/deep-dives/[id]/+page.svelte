<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { SITE_NAME } from '#lib/site.js';
	import { findTrackUnit } from '#lib/book-map.js';
	import DrillSession from '#lib/components/DrillSession.svelte';
	import QuickRecapDrawer from '#lib/components/QuickRecapDrawer.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const trackUnit = $derived(findTrackUnit(data.mod.id));

	let openFor = $state<string | null>(null);
	const recapOpen = $derived(openFor === data.mod.id);

	async function openRecap() {
		openFor = data.mod.id;
		await tick();
		document.getElementById('quick-recap')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}

	function toggleRecap() {
		openFor = recapOpen ? null : data.mod.id;
	}
</script>

<svelte:head><title>{data.mod.title} · {SITE_NAME}</title></svelte:head>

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
		<span class="pill-brand">{data.mod.tag}</span>
		<span class="text-xs text-ink-10">Deep dive</span>
	</div>
	<h1 class="mt-3 text-2xl font-semibold tracking-tight text-ink-12 sm:mt-4 sm:text-3xl">{data.mod.title}</h1>

	{#key data.mod.id}
		<DrillSession
			questions={data.questions}
			title={data.mod.title}
			eyebrow={`Deep dive · ${data.mod.tag}`}
			recap={data.recap}
			onOpenRecap={openRecap}
			nextHref={data.nextMod ? resolve('/deep-dives/[id]', { id: data.nextMod.id }) : resolve('/')}
			nextLabel={data.nextMod ? data.nextMod.title : 'All tracks'}
		/>
	{/key}

	<QuickRecapDrawer
		open={recapOpen}
		ontoggle={toggleRecap}
		slugs={data.mod.slugs}
		title={data.mod.title}
		recap={data.recap}
	/>
</article>
