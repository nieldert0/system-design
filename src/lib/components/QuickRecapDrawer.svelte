<script lang="ts">
	import type { Component } from 'svelte';
	import { untrack } from 'svelte';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { getDiagrams } from '#lib/diagram-map.js';

	let {
		slug,
		slugs,
		title,
		recap = [],
		docComponent,
		open = false,
		ontoggle
	}: {
		slug?: string;
		slugs?: string[];
		title: string;
		recap?: { id: string; title: string; summary: string }[];
		docComponent?: Component;
		open?: boolean;
		ontoggle?: () => void;
	} = $props();

	const allSlugs = $derived(slugs ?? (slug ? [slug] : []));
	const entries = $derived(allSlugs.flatMap((s) => getDiagrams(s)));
	const key = $derived(allSlugs.join(','));
	let selected = $state(0);
	let loaded = $state.raw<Record<string, Component>>({});
	let failed = $state.raw<Record<string, boolean>>({});
	let showNotes = $state(false);
	const inFlight = new Set<string>();
	const panelId = $derived(`recap-${key.replace(/[^a-z0-9-]/gi, '-')}`);

	// Reset diagram selection and notes only when navigating to a different chapter/topic.
	let prevKey = untrack(() => key);
	$effect(() => {
		if (key !== prevKey) {
			prevKey = key;
			selected = 0;
			showNotes = false;
		}
	});

	const entry = $derived(entries[selected] ?? entries[0]);
	const entryKey = $derived(entry ? `${entry.name}:${entry.label}` : '');

	// Load only the selected diagram, the first time it's shown.
	$effect(() => {
		if (!open || !entry) return;
		const k = entryKey;
		if (loaded[k] || failed[k] || inFlight.has(k)) return;
		inFlight.add(k);
		entry
			.load()
			.then((m) => {
				loaded = { ...loaded, [k]: m.default };
			})
			.catch(() => {
				failed = { ...failed, [k]: true };
			})
			.finally(() => {
				inFlight.delete(k);
			});
	});

	const Diagram = $derived(loaded[entryKey]);
	const DocComponent = $derived(docComponent);

	function handleToggle(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
		// Release focus after a pointer click so Space (scroll) or Enter (next question) doesn't re-toggle it closed.
		if (e.detail > 0) e.currentTarget.blur();
		ontoggle?.();
	}
</script>

<section id="quick-recap" class="mt-8 overflow-hidden rounded-xl border border-ink-6 bg-raised">
	<button
		type="button"
		class="flex min-h-14 w-full select-none items-center gap-3 bg-raised px-4 py-3.5 text-left text-sm font-semibold text-ink-12 transition-colors hover:text-brand-ink sm:px-5 sm:py-4"
		aria-expanded={open}
		aria-controls={panelId}
		onclick={handleToggle}
	>
		<span class="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink">
			<BookOpen class="size-4" aria-hidden="true" />
		</span>
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span>{entries.length ? 'Quick recap & diagrams' : 'Quick recap'}</span>
			{#if entries.length || recap.length}
				<span class="text-xs font-normal text-ink-11">
					{[
						entries.length ? `${entries.length} ${entries.length === 1 ? 'diagram' : 'diagrams'}` : '',
						recap.length ? `${recap.length} ${recap.length === 1 ? 'takeaway' : 'takeaways'}` : ''
					]
						.filter(Boolean)
						.join(' · ')}
				</span>
			{/if}
		</span>
		<ChevronDown
			class="size-5 shrink-0 text-ink-10 transition-transform duration-150 {open ? 'rotate-180 text-brand-ink' : ''}"
			aria-hidden="true"
		/>
	</button>

	{#if open}
		<div id={panelId} class="border-t border-ink-6 px-4 pt-4 pb-5 sm:px-5 sm:pt-5 sm:pb-6">
			<h2 class="sr-only">Quick recap: {title}</h2>

			{#if entries.length > 1}
				<div class="flex flex-wrap gap-2" role="group" aria-label="Diagrams">
					{#each entries as e, i (`${e.name}:${e.label}:${i}`)}
						<button
							type="button"
							aria-pressed={selected === i}
							onclick={() => (selected = i)}
							class={[
								'h-8 rounded-lg border px-3 text-xs font-medium tracking-ui transition-colors max-md:h-11',
								selected === i
									? 'border-brand-border bg-brand text-brand-on'
									: 'border-ink-6 bg-raised text-ink-12 hover:border-ink-7'
							]}>{e.label}</button
						>
					{/each}
				</div>
			{/if}

			{#if entry}
				<div class={entries.length > 1 ? 'mt-4' : ''} aria-label={entry.label}>
					{#if Diagram}
						<Diagram />
					{:else if failed[entryKey]}
						<p class="text-sm text-ink-11">The diagram couldn't load.</p>
					{:else}
						<p class="text-sm text-ink-11">Loading diagram…</p>
					{/if}
				</div>
			{/if}

			{#if recap.length}
				<h3 class="mt-6 text-xs font-semibold tracking-ui text-ink-11 uppercase">Key takeaways</h3>
				<ul class="mt-3 grid gap-3 sm:grid-cols-2">
					{#each recap as item (item.id)}
						<li class="rounded-lg border border-ink-6 bg-ink-3 p-3.5 text-sm">
							<p class="font-semibold text-ink-12">{item.title}</p>
							<p class="mt-1 text-xs leading-relaxed text-ink-11">{item.summary}</p>
						</li>
					{/each}
				</ul>
			{/if}

			{#if DocComponent}
				<details class="mt-6 rounded-lg border border-ink-6 bg-background px-4 py-2 sm:py-3" bind:open={showNotes}>
					<summary class="flex min-h-11 cursor-pointer select-none items-center text-sm font-medium text-ink-12 sm:min-h-0">Full reference notes</summary>
					{#if showNotes}
						<div class="prose mt-4 max-w-none prose-h2:mt-8"><DocComponent /></div>
					{/if}
				</details>
			{/if}
		</div>
	{/if}
</section>
