<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { outline } from '#lib/outline.js';
	import { socraticReady, written } from '#lib/content.js';
	import { sectionIcon } from '#lib/icons.js';
	import Check from '@lucide/svelte/icons/check';
	import { progress } from '#lib/progress-state.svelte.js';
	import { mastery } from '#lib/mastery-state.svelte.js';

	let { onnavigate }: { onnavigate?: () => void } = $props();

	const dueSlugs = $derived(new Set(mastery.getDueReviews().map((r) => r.slug)));

	function moduleLevelSummary(slug: string): string | null {
		const m = mastery.getModule(slug);
		if (!m?.placed) return null;
		const levels = Object.values(m.subskills).map((s) => s.level);
		if (!levels.length) return null;
		const avg = Math.round((levels.reduce<number>((a, b) => a + b, 0) / (levels.length * 5)) * 100);
		return `${avg}%`;
	}
</script>

<nav aria-label="Modules" class="flex flex-col gap-7 text-sm">
	{#each outline as section (section.slug)}
		{@const Icon = sectionIcon(section.slug)}
		<div>
			<h2 class="mb-2 flex items-center gap-1.5 px-3 text-xs text-ink-11"><Icon class="size-3.5" aria-hidden="true" />{section.title}</h2>
			<ul class="flex flex-col gap-px">
				{#each section.modules as mod (mod.slug)}
					<li>
						{#if written.has(mod.slug)}
							{@const current = page.params.slug === mod.slug}
							{@const mastered = mastery.isMastered(mod.slug)}
							{@const passed = mastered || progress.isPassed(mod.slug)}
							{@const summary = !mastered ? moduleLevelSummary(mod.slug) : null}
							{@const due = dueSlugs.has(mod.slug)}
							<a
								href={resolve('/modules/[slug]', { slug: mod.slug })}
								onclick={onnavigate}
								aria-current={current ? 'page' : undefined}
								class="flex items-center gap-2 rounded-md px-3 py-1.5 leading-5 text-ink-12 transition-colors duration-150 hover:bg-accent aria-[current=page]:bg-ink-4 aria-[current=page]:font-medium"
								><span class="flex-1">{mod.title}</span
								>{#if due}<span class="font-mono text-2xs text-red-11">due</span>{:else if passed}<Check class="size-3.5 shrink-0 text-green-11" aria-label={mastered ? 'Mastered' : 'Passed'} />{:else if summary}<span class="font-mono text-2xs tabular-nums text-ink-11">{summary}</span>{:else if socraticReady.has(mod.slug)}<span class="font-mono text-2xs text-ink-10">tutor</span>{/if}</a
							>
						{:else}
							<span class="block px-3 py-1.5 leading-5 text-ink-10">{mod.title}<span class="sr-only"> (planned)</span></span>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</nav>
