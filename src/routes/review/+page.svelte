<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { loadQuestionsForBankIds } from '#lib/chapter-banks.js';
	import { drills } from '#lib/drill-state.svelte.js';
	import type { DrillQuestion } from '#lib/questions.js';
	import { SITE_NAME } from '#lib/site.js';
	import DrillSession from '#lib/components/DrillSession.svelte';

	let queue = $state<DrillQuestion[] | null>(null);

	onMount(async () => {
		// Already ordered: missed first, then most overdue.
		const due = drills.getDueQuestions();
		const slugs = [...new Set(due.map((d) => d.slug))];
		const byId = new Map((await loadQuestionsForBankIds(slugs)).map((q) => [q.id, q]));
		queue = due.map((d) => byId.get(d.questionId)).filter((q): q is DrillQuestion => !!q);
	});
</script>

<svelte:head><title>Review · {SITE_NAME}</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<div class="flex flex-wrap items-center gap-3">
		<a
			class="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline max-md:py-3"
			href={resolve('/')}>← Back to tracks</a
		>
		{#if queue?.length}<span class="pill-red tabular-nums">{queue.length} due</span>{/if}
	</div>
	<h1 class="mt-4 text-2xl font-semibold tracking-tight text-ink-12 sm:text-3xl">Review</h1>

	{#if !queue}
		<div class="mt-6 rounded-xl border border-ink-6 bg-raised p-6 text-sm text-ink-11" aria-live="polite">
			Loading questions…
		</div>
	{:else if queue.length}
		<DrillSession questions={queue} title="Review" fixedQueue nextHref={resolve('/')} nextLabel="Back to tracks" />
	{:else}
		<section class="mt-6 rounded-xl border border-ink-6 bg-raised p-8 text-center">
			<span class="pill-green">0 due</span>
			<h2 class="mt-4 text-xl font-semibold tracking-tight text-ink-12">All caught up!</h2>
			<p class="mt-2 text-sm text-ink-11">Questions you miss or that are due for spaced review will show up here.</p>
			<a href={resolve('/')} class="btn-brand mt-6">Back to tracks</a>
		</section>
	{/if}
</div>
