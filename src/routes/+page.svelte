<script lang="ts">
	import { resolve } from '$app/paths';
	import { outline } from '#lib/outline.js';
	import { SITE_NAME } from '#lib/site.js';
	import { sectionIcon } from '#lib/icons.js';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { moduleProgress } from '#lib/course.js';
	import { lessonDone } from '#lib/lesson-status.svelte.js';

	const first = outline[0];
	const start = first.modules[0];
	const StartIcon = sectionIcon(first.slug);
	const href = (slug: string) => resolve('/modules/[slug]', { slug });
	const moduleHref = (slug: string) => resolve('/modules/[slug=section]', { slug });
</script>

<div class="max-w-3xl">
	<h1 class="text-3xl tracking-tight text-ink-12">{SITE_NAME}</h1>
	<p class="mt-3 text-base text-ink-11">
		Free, sourced notes on the system design topics interviewers ask about.
	</p>

	<a
		href={href(start.slug)}
		class="group mt-10 flex items-center gap-4 rounded-lg bg-raised p-5 shadow-card transition-transform duration-150 ease-out active:scale-[.99] motion-reduce:transition-none motion-reduce:active:scale-100"
	>
		<span class="grid size-10 shrink-0 place-items-center rounded-md bg-ink-3 text-ink-11"><StartIcon class="size-5" aria-hidden="true" /></span>
		<span class="min-w-0 flex-1">
			<span class="block text-sm text-ink-11">Start with module 1 · {first.title}</span>
			<span class="mt-1 block text-xl text-ink-12">{start.title}</span>
		</span>
		<span class="hidden h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground sm:inline-flex"
			>Read<ArrowRight class="size-4 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" /></span
		>
	</a>

	<h2 class="mt-12 text-sm text-ink-11">All modules</h2>
	<div class="mt-4 grid gap-4 sm:grid-cols-2">
		{#each outline as section (section.slug)}
			{@const SectionIcon = sectionIcon(section.slug)}
			{@const p = moduleProgress(section, lessonDone)}
			<section class="rounded-lg bg-raised p-4 shadow-card">
				<a href={moduleHref(section.slug)} class="group flex items-center gap-2">
					<SectionIcon class="size-4 text-ink-10" aria-hidden="true" />
					<h3 class="flex-1 text-base text-ink-12 group-hover:underline group-hover:underline-offset-2">{section.title}</h3>
					<span class={['font-mono text-xs tabular-nums', p.complete ? 'text-green-11' : 'text-ink-11']}
						>{p.done ? `${p.done}/${p.total} done` : `${p.total} lessons`}</span
					>
				</a>
				<ul class="mt-3 flex flex-col gap-1 text-sm">
					{#each section.modules as mod (mod.slug)}
						<li><a class="text-ink-12 underline underline-offset-2" href={href(mod.slug)}>{mod.title}</a></li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
</div>
