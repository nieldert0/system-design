<script lang="ts">
	import { setContext } from 'svelte';
	import { resolve } from '$app/paths';
	import { findModule, neighbours } from '#lib/content.js';
	import { lessonPosition, moduleNeighbours } from '#lib/course.js';
	import { SITE_NAME } from '#lib/site.js';
	import { sectionIcon } from '#lib/icons.js';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Quiz from '#lib/components/Quiz.svelte';
	import SocraticSession from '#lib/components/SocraticSession.svelte';
	import { mastery } from '#lib/mastery-state.svelte.js';
	import { progress } from '#lib/progress-state.svelte.js';
	import type { LearningMode } from '#lib/mastery.js';
	import { tick } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// Source chips read the module's sources from here.
	setContext('sources', () => data.meta.sources);
	setContext('module-slug', () => data.slug);
	// Glossary terms: the first <Term> per id in this module claims the underline.
	let seen = new Set<string>();
	let seenFor = '';
	setContext('glossary-claim', (id: string) => {
		if (seenFor !== data.slug) [seen, seenFor] = [new Set(), data.slug];
		const first = !seen.has(id);
		seen.add(id);
		return first;
	});
	const nav = $derived(neighbours(data.slug));
	const position = $derived(lessonPosition(data.slug));
	// The last lesson of a module hands over to the next module's page, not straight to its first lesson.
	const nextModule = $derived(
		nav.next && nav.next.section !== data.meta.section ? moduleNeighbours(data.meta.section).next : undefined
	);
	// The first lesson of a module steps back to its module's page, as the last steps on to the next one.
	const startsModule = $derived(position?.number === 1);
	const SectionIcon = $derived(sectionIcon(data.meta.section));
	// On-page contents: built from the rendered h2s, which get ids so the links can jump to them.
	let prose = $state<HTMLElement | undefined>(undefined);
	let toc = $state<{ id: string; text: string }[]>([]);
	const hasTutor = $derived(Boolean(data.tutor));
	const mode = $derived<LearningMode>(hasTutor ? (mastery.getMode() ?? 'reference') : 'reference');
	const modProgress = $derived(mastery.getModule(data.slug));

	function setMode(next: LearningMode) {
		mastery.setMode(next);
	}

	async function openReferenceAt(anchor?: string) {
		mastery.setMode('reference');
		if (!anchor) return;
		await tick();
		document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth' });
	}

	$effect(() => {
		void data.slug;
		void mode;
		if (!prose) {
			toc = [];
			return;
		}
		toc = [...prose.querySelectorAll('h2')].map((h) => {
			h.id ||= h.textContent!.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
			h.classList.add('scroll-mt-24');
			return { id: h.id, text: h.textContent! };
		});
	});

	// Highlight the section being read: the last heading that has scrolled past the top third of the screen.
	let current = $state<string | undefined>(undefined);
	$effect(() => {
		if (!prose || !toc.length) return;
		const headings = toc.map((t) => document.getElementById(t.id)).filter((h): h is HTMLElement => !!h);
		const update = () => {
			const line = window.innerHeight / 3;
			current = headings.filter((h) => h.getBoundingClientRect().top <= line).at(-1)?.id ?? headings[0]?.id;
		};
		update();
		window.addEventListener('scroll', update, { passive: true });
		return () => window.removeEventListener('scroll', update);
	});
	// Reading to the end in reference mode marks the lesson read (module progress, Continue).
	let lessonEnd = $state<HTMLElement | undefined>(undefined);
	$effect(() => {
		const slug = data.slug;
		if (!lessonEnd || mode !== 'reference') return;
		const io = new IntersectionObserver((es) => {
			if (es.some((e) => e.isIntersecting)) progress.markRead(slug);
		});
		io.observe(lessonEnd);
		return () => io.disconnect();
	});
	const readFirst = $derived((data.meta.readFirst ?? []).map((s: string) => findModule(s)!));
</script>

<svelte:head><title>{data.meta.title} · {SITE_NAME}</title></svelte:head>

{#snippet modLink(mod: { slug: string; title: string })}
	<a class="underline underline-offset-2" href={resolve('/modules/[slug]', { slug: mod.slug })}>{mod.title}</a>
{/snippet}

<article class="relative max-w-[68ch]">
	{#if toc.length >= 3 && mode === 'reference'}
		<!-- On wide screens the contents sit in a quiet right column that follows the reader; phones skip it. -->
		<nav aria-labelledby="toc-heading" class="absolute top-0 left-full ml-12 hidden h-full w-48 xl:block">
			<div class="sticky top-20">
				<h2 id="toc-heading" class="text-xs text-ink-11">On this page</h2>
				<ol class="mt-3 border-l border-ink-6 text-sm">
					{#each toc as item (item.id)}
						<li>
							<a
								href="#{item.id}"
								aria-current={current === item.id ? 'location' : undefined}
								class="-ml-px block border-l py-1 pl-3 leading-5 transition-colors duration-150 {current === item.id
									? 'border-ink-12 text-ink-12'
									: 'border-transparent text-ink-11 hover:text-ink-12'}">{item.text}</a
							>
						</li>
					{/each}
				</ol>
			</div>
		</nav>
	{/if}
	<p class="flex items-center gap-1.5 text-sm text-ink-11">
		<SectionIcon class="size-4" aria-hidden="true" /><a class="underline-offset-2 hover:text-ink-12 hover:underline" href={resolve('/modules/[slug=section]', { slug: data.meta.section })}>{data.sectionTitle}</a
		>{#if position}<span aria-hidden="true">·</span><span class="tabular-nums">Lesson {position.number} of {position.count}</span>{/if}
	</p>
	<h1 class="mt-3 text-3xl tracking-tight text-ink-12">{data.meta.title}</h1>

	{#if readFirst.length}
		<p class="mt-4 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-11">
			<BookOpen class="size-4" aria-hidden="true" />Read first:
			{#each readFirst as mod, i (mod.slug)}{#if i}, {/if}{@render modLink(mod)}{/each}
		</p>
	{/if}

	{#if hasTutor}
		<div class="mt-6 flex flex-wrap items-center justify-between gap-3">
			<div class="inline-flex rounded-lg bg-ink-3 p-1" role="tablist" aria-label="Learning mode">
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'reference'}
					onclick={() => setMode('reference')}
					class={[
						'h-8 rounded-md px-3.5 text-sm tracking-ui transition-colors duration-150 max-md:h-11',
						mode === 'reference' ? 'bg-raised text-ink-12 shadow-button' : 'text-ink-11 hover:text-ink-12'
					]}
				>
					Reference
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'tutor'}
					onclick={() => setMode('tutor')}
					class={[
						'h-8 rounded-md px-3.5 text-sm tracking-ui transition-colors duration-150 max-md:h-11',
						mode === 'tutor' ? 'bg-raised text-ink-12 shadow-button' : 'text-ink-11 hover:text-ink-12'
					]}
				>
					Tutor
				</button>
			</div>
			{#if mode === 'reference' && !modProgress?.placed}
				<p class="text-xs text-ink-11">
					Want to actually master this?
					<button type="button" onclick={() => setMode('tutor')} class="underline underline-offset-2 text-ink-12">Start diagnostic</button>
				</p>
			{/if}
		</div>
	{/if}

	{#if mode === 'tutor' && data.tutor}
		{#key data.slug}
			<SocraticSession slug={data.slug} title={data.meta.title} bank={data.tutor} onOpenReference={openReferenceAt} />
		{/key}
	{:else}

		<div bind:this={prose} class="prose mt-8 max-w-none prose-h2:mt-10">
			<data.component />
		</div>

		{#if data.tutor}
			<div class="mt-12 rounded-lg bg-raised p-5 shadow-card">
				<h2 class="text-xl text-ink-12">Ready to test yourself?</h2>
				<p class="mt-1.5 text-sm text-ink-11">
					Switch to Socratic Tutor mode for a diagnostic, subskill map (0–5), misconception probing, and a final mixed assessment.
				</p>
				<button
					type="button"
					onclick={() => setMode('tutor')}
					class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>
					{modProgress?.placed ? 'Continue tutor session' : 'Start diagnostic'}
				</button>
			</div>
		{:else}
			<Quiz slug={data.slug} questions={data.meta.quiz} />
		{/if}
	{/if}

	<section class="mt-12">
		<h2 class="text-xl text-ink-12">Sources</h2>
		<ol class="mt-3 flex list-decimal flex-col gap-2 pl-6 text-sm marker:text-ink-11 marker:font-mono marker:tabular-nums">
			{#each data.meta.sources as s (s.id)}
				<li id="source-{s.id}" class="scroll-mt-24 rounded target:bg-raised">
					<a class="underline underline-offset-2" href={s.url} rel="external noopener" target="_blank">{s.title}<ArrowUpRight class="ml-0.5 inline size-3.5 align-[-2px] text-ink-10" aria-hidden="true" /></a>
					<span class="text-ink-11">· {s.license} · {s.use}</span>
				</li>
			{/each}
		</ol>
	</section>

	<nav bind:this={lessonEnd} aria-label="Previous and next" class="mt-12 flex justify-between gap-4 text-sm">
		<div>{#if startsModule}<span class="flex items-center gap-1 text-xs text-ink-11"><ArrowLeft class="size-3.5" aria-hidden="true" />Module</span><a class="underline underline-offset-2" href={resolve('/modules/[slug=section]', { slug: data.meta.section })}>{data.sectionTitle}</a>{:else if nav.prev}<span class="flex items-center gap-1 text-xs text-ink-11"><ArrowLeft class="size-3.5" aria-hidden="true" />Previous</span>{@render modLink(nav.prev)}{/if}</div>
		<div class="text-right">{#if nextModule}<span class="flex items-center justify-end gap-1 text-xs text-ink-11">Next module<ArrowRight class="size-3.5" aria-hidden="true" /></span><a class="underline underline-offset-2" href={resolve('/modules/[slug=section]', { slug: nextModule.slug })}>{nextModule.title}</a>{:else if nav.next}<span class="flex items-center justify-end gap-1 text-xs text-ink-11">Next<ArrowRight class="size-3.5" aria-hidden="true" /></span>{@render modLink(nav.next)}{/if}</div>
	</nav>

	{#if !nav.next}
		<div class="mt-8 rounded-lg bg-raised p-5 text-sm shadow-card">
			<p class="text-ink-12">You've reached the end of the outline.</p>
			<p class="mt-1 text-ink-11">
				Pick a timeline on the <a class="underline underline-offset-2" href={resolve('/study-plan')}>study plan</a>, or go back to the
				<a class="underline underline-offset-2" href={resolve('/')}>start</a>.
			</p>
		</div>
	{/if}
</article>
