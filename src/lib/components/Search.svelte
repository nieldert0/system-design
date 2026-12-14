<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import BookMarked from '@lucide/svelte/icons/book-marked';
	import Compass from '@lucide/svelte/icons/compass';
	import Zap from '@lucide/svelte/icons/zap';
	import BookA from '@lucide/svelte/icons/book-a';
	import Layers from '@lucide/svelte/icons/layers';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as Command from '#lib/components/ui/command/index.js';
	import type { SearchEntry } from '../../routes/search.json/+server.js';

	let open = $state(false);
	let entries = $state<SearchEntry[]>([]);
	const icons: Record<string, typeof Layers> = { track: Layers, chapter: BookMarked, 'deep-dive': Compass, topic: Zap, term: BookA };
	const groups = [
		['track', 'Tracks'],
		['chapter', 'Book chapters'],
		['deep-dive', 'Deep dives'],
		['topic', 'Topics'],
		['term', 'Glossary']
	] as const;

	// Load the index the first time search opens.
	$effect(() => {
		if (!open || entries.length) return;
		fetch(resolve('/search.json'))
			.then((r) => r.json())
			.then((e) => (entries = e))
			.catch(() => {});
	});

	function onkeydown(e: KeyboardEvent) {
		if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			open = !open;
		}
	}

	function select(href: string) {
		open = false;
		goto(href);
	}
</script>

<svelte:window {onkeydown} />

<button
	type="button"
	onclick={() => (open = true)}
	class="inline-flex h-9 items-center gap-2 rounded-lg border border-ink-6 bg-raised px-3 text-sm text-ink-11 transition-colors duration-150 hover:border-ink-7 hover:text-ink-12 focus-visible:outline-2 focus-visible:outline-ink-10 max-md:size-11 max-md:justify-center max-md:px-0"
	aria-label="Search"
>
	<SearchIcon class="size-4" aria-hidden="true" />
	<span class="max-md:hidden">Search</span>
	<kbd class="ml-2 inline-flex h-5 items-center rounded-md border border-ink-5 px-1.5 font-mono text-2xs text-ink-10 max-md:hidden">⌘K</kbd>
</button>

<Command.Dialog bind:open showCloseButton title="Search" description="Search tracks, chapters, topics and terms…">
	<Command.Input placeholder="Search tracks, chapters, topics and terms…" />
	<Command.List>
		<Command.Empty>No results.</Command.Empty>
		{#each groups as [kind, heading] (kind)}
			{@const items = entries.filter((e) => (e.kind as string) === kind)}
			{#if items.length}
				<Command.Group {heading}>
					{#each items as e (e.href)}
						{@const Icon = icons[kind]}
						<Command.Item value="{e.label} {e.context} {e.href}" onSelect={() => select(e.href)}>
							<Icon aria-hidden="true" />
							<span>{e.label}</span>
							<span class="ml-auto truncate text-xs text-ink-11">{e.context}</span>
						</Command.Item>
					{/each}
				</Command.Group>
			{/if}
		{/each}
	</Command.List>
</Command.Dialog>
