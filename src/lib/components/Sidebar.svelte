<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { outline } from '#lib/outline.js';
	import { moduleProgress } from '#lib/course.js';
	import { sectionIcon } from '#lib/icons.js';
	import { dueLessons, lessonDone, lessonStatus } from '#lib/lesson-status.svelte.js';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LessonStatus from './LessonStatus.svelte';

	let { onnavigate }: { onnavigate?: () => void } = $props();

	const due = $derived(dueLessons());
	// The module being read, whether on its landing page or one of its lessons.
	const currentModule = $derived(
		outline.find((s) => s.slug === page.params.slug || s.modules.some((m) => m.slug === page.params.slug))?.slug
	);
	// Modules the learner opened or closed by hand; the current one is open unless closed.
	let toggled = $state<Record<string, boolean>>({});
	const isOpen = (slug: string) => toggled[slug] ?? slug === currentModule;
</script>

<nav aria-label="Modules" class="flex flex-col gap-1 text-sm">
	{#each outline as section (section.slug)}
		{@const Icon = sectionIcon(section.slug)}
		{@const p = moduleProgress(section, lessonDone)}
		{@const open = isOpen(section.slug)}
		{@const anyDue = section.modules.some((m) => due.has(m.slug))}
		<div>
			<div class="flex items-center rounded-md transition-colors duration-150 hover:bg-accent">
				<a
					href={resolve('/modules/[slug=section]', { slug: section.slug })}
					onclick={onnavigate}
					aria-current={page.params.slug === section.slug ? 'page' : undefined}
					class="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-3 leading-5 text-ink-12 aria-[current=page]:font-medium max-md:min-h-11"
					><Icon class="size-3.5 shrink-0 text-ink-10" aria-hidden="true" /><span class="flex-1 truncate">{section.title}</span
					>{#if anyDue && !open}<span class="font-mono text-2xs text-red-11">due</span>{:else}<span
							class={['font-mono text-2xs tabular-nums', p.complete ? 'text-green-11' : 'text-ink-10']}
							aria-label="{p.done} of {p.total} lessons done">{p.done}/{p.total}</span
						>{/if}</a
				>
				<button
					type="button"
					onclick={() => (toggled[section.slug] = !open)}
					aria-expanded={open}
					aria-controls="lessons-{section.slug}"
					aria-label="{open ? 'Hide' : 'Show'} {section.title} lessons"
					class="grid size-8 shrink-0 place-items-center rounded-md text-ink-10 hover:text-ink-12 max-md:size-11"
					><ChevronRight class={['size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none', open && 'rotate-90']} aria-hidden="true" /></button
				>
			</div>
			{#if open}
				<ul id="lessons-{section.slug}" class="mt-px mb-2 ml-5 flex flex-col gap-px border-l border-ink-6 pl-2">
					{#each section.modules as mod (mod.slug)}
						<li>
							<a
								href={resolve('/modules/[slug]', { slug: mod.slug })}
								onclick={onnavigate}
								aria-current={page.params.slug === mod.slug ? 'page' : undefined}
								class="flex items-center gap-2 rounded-md px-2 py-1.5 leading-5 text-ink-12 transition-colors duration-150 hover:bg-accent aria-[current=page]:bg-ink-4 aria-[current=page]:font-medium max-md:min-h-11"
								><span class="flex-1">{mod.title}</span><LessonStatus status={lessonStatus(mod.slug, due)} /></a
							>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/each}
</nav>
