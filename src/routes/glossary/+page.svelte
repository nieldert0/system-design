<script lang="ts">
	import { resolve } from '$app/paths';
	import { glossary } from '#lib/glossary.js';
	import { findModule } from '#lib/content.js';
	import { SITE_NAME } from '#lib/site.js';

	const terms = [...glossary].sort((a, b) => a.term.localeCompare(b.term));
</script>

<svelte:head><title>Glossary · {SITE_NAME}</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<a href={resolve('/')} class="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline max-md:min-h-11"
		>← Back to tracks</a
	>

	<header class="mt-6">
		<h1 class="text-3xl font-semibold tracking-tight text-ink-12">Glossary</h1>
		<p class="mt-3 text-base text-ink-11">Every term the lessons define, with where the definition comes from.</p>
		<p class="mt-4"><span class="pill-sky">{terms.length} terms</span></p>
	</header>

	<dl class="mt-8 flex flex-col gap-3">
		{#each terms as e (e.id)}
			{@const mod = findModule(e.module)}
			<div id={e.id} class="scroll-mt-16 rounded-xl border border-ink-6 bg-raised p-5">
				<dt class="text-base font-semibold text-ink-12">{e.term}</dt>
				<dd class="mt-2 text-sm leading-relaxed text-ink-12">{e.definition}</dd>
				<dd class="mt-3 border-t border-ink-6 pt-3 text-xs text-ink-11">
					Source: <a
						class="underline underline-offset-2 hover:text-ink-12"
						href={e.source.url}
						rel="external noopener"
						target="_blank">{e.source.title}</a
					>
					· {e.source.license}
					{#if mod}
						· Taught in
						<a
							class="text-brand-ink underline underline-offset-2"
							href={resolve('/modules/[slug]', { slug: mod.slug })}>{mod.title}</a
						>
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
</div>
