<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { resolve } from '$app/paths';
	import { studyPlan } from '#lib/study-plan.js';
	import { findModule, socraticReady, written } from '#lib/content.js';
	import { progress } from '#lib/progress-state.svelte.js';
	import { mastery } from '#lib/mastery-state.svelte.js';
	import { renderBar } from '#lib/mastery.js';
	import StateTransferDialog from '#lib/components/StateTransferDialog.svelte';
	import { SITE_NAME } from '#lib/site.js';

	const tier = $derived(studyPlan.find((t) => t.id === (progress.getTier() ?? 'short'))!);
	const isDone = (slug: string) => mastery.isMastered(slug) || progress.isPassed(slug);
	const passed = $derived(tier.slugs.filter(isDone).length);
	const dueReviews = $derived(mastery.getDueReviews());
	let transferOpen = $state(false);

	function modPct(slug: string): number | null {
		const m = mastery.getModule(slug);
		if (!m?.placed) return null;
		const vals = Object.values(m.subskills).map((s) => s.level);
		if (!vals.length) return null;
		return Math.round((vals.reduce<number>((a, b) => a + b, 0) / (vals.length * 5)) * 100);
	}
</script>

<svelte:head><title>Study plan · {SITE_NAME}</title></svelte:head>

<div class="max-w-[68ch]">
	<div class="flex flex-wrap items-baseline justify-between gap-3">
		<h1 class="text-3xl tracking-tight text-ink-12">Study plan</h1>
		<button
			type="button"
			onclick={() => (transferOpen = true)}
			class="h-8 rounded-md bg-raised px-3 text-xs tracking-ui text-ink-12 shadow-button max-md:h-11"
		>
			Save / Resume state
		</button>
	</div>
	<p class="mt-3 text-base text-ink-11">How long until your interview? Pick a timeline for a list that fits it.</p>

	{#if dueReviews.length}
		<section class="mt-6 rounded-lg bg-raised p-4 shadow-card" aria-label="Due spaced reviews">
			<div class="flex items-baseline justify-between gap-2">
				<h2 class="text-base text-ink-12">Due for spaced review</h2>
				<span class="font-mono text-xs tabular-nums text-red-11">{dueReviews.length} due</span>
			</div>
			<p class="mt-1 text-xs text-ink-11">Re-test earlier subskills to keep their levels from slipping.</p>
			<ul class="mt-3 flex flex-col gap-1.5 text-sm">
				{#each dueReviews.slice(0, 5) as item (`${item.slug}:${item.subskillId}`)}
					{@const mod = findModule(item.slug)}
					{#if mod}
						<li class="flex items-center justify-between gap-2">
							<a
								href={resolve('/modules/[slug]', { slug: item.slug })}
								onclick={() => mastery.setMode('tutor')}
								class="underline underline-offset-2 text-ink-12"
							>
								{mod.title}
							</a>
							<span class="font-mono text-xs tabular-nums text-ink-11">{item.subskillId} · {item.level}/5</span>
						</li>
					{/if}
				{/each}
			</ul>
		</section>
	{/if}

	<fieldset class="mt-8">
		<legend class="sr-only">Time until your interview</legend>
		<div class="inline-flex rounded-lg bg-ink-3 p-1 max-md:flex max-md:w-full">
			{#each studyPlan as t (t.id)}
				<label
					class="relative flex h-8 cursor-pointer items-center rounded-md px-3.5 text-sm text-ink-11 transition-colors duration-150 has-checked:bg-raised has-checked:text-ink-12 has-checked:shadow-button has-focus-visible:outline-2 has-focus-visible:outline-ring max-md:h-11 max-md:flex-1 max-md:justify-center"
				>
					<input
						type="radio"
						name="tier"
						value={t.id}
						class="sr-only"
						checked={tier.id === t.id}
						onchange={() => progress.setTier(t.id)}
					/>
					{t.label}
				</label>
			{/each}
		</div>
	</fieldset>

	<p class="mt-4 text-sm text-ink-11">{tier.summary} {passed} of {tier.slugs.length} passed.</p>

	<ol class="mt-6 flex flex-col">
		{#each tier.slugs as slug, i (slug)}
			{@const mod = findModule(slug)!}
			{@const done = isDone(slug)}
			{@const pct = modPct(slug)}
			<li class="flex min-h-10 items-center gap-3 border-b border-ink-5 py-2 text-sm [border-bottom-width:0.5px]">
				<span class="w-6 shrink-0 text-xs text-ink-11 font-mono tabular-nums">{i + 1}</span>
				<span class="flex-1">
					{#if written.has(slug)}
						<a class="underline underline-offset-2" href={resolve('/modules/[slug]', { slug })}>{mod.title}</a>
					{:else}
						<span class="text-ink-11">{mod.title} <span class="text-xs">· coming soon</span></span>
					{/if}
					<span class="block text-xs text-ink-11">{mod.sectionTitle}</span>
				</span>
				{#if pct !== null && !done}
					<span class="font-mono text-xs tabular-nums text-ink-11 max-sm:hidden">{renderBar(pct, 100, 6)} {pct}%</span>
				{:else if socraticReady.has(slug) && !done}
					<span class="font-mono text-2xs text-ink-10">tutor</span>
				{/if}
				{#if done}<Check class="size-4 shrink-0 text-green-11" aria-label="Passed" />{/if}
			</li>
		{/each}
	</ol>
</div>

<StateTransferDialog bind:open={transferOpen} />
