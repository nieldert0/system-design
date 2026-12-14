<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import Layers from '@lucide/svelte/icons/layers';
	import { resolve } from '$app/paths';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import Search from '#lib/components/Search.svelte';
	import { SITE_NAME } from '#lib/site.js';
	import { hydrateProgress } from '#lib/progress-state.svelte.js';
	import { hydrateMastery } from '#lib/mastery-state.svelte.js';
	import { drills, hydrateDrills } from '#lib/drill-state.svelte.js';
	import { BOOK_TITLE } from '#lib/book-map.js';
	import { onMount } from 'svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const dueCount = $derived(drills.getDueQuestions().length);
	onMount(() => {
		hydrateProgress();
		hydrateMastery();
		hydrateDrills();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{SITE_NAME}</title>
</svelte:head>

<header class="sticky top-0 z-40 border-b border-ink-6 bg-background/90 backdrop-blur">
	<div class="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:h-16 sm:gap-3 sm:px-6">
		<a href={resolve('/')} class="flex min-h-11 items-center gap-2.5">
			<span class="grid size-8 place-items-center rounded-lg bg-brand text-brand-on"><Layers class="size-4" aria-hidden="true" /></span>
			<span class="font-bold tracking-tight text-ink-12 max-sm:hidden">{SITE_NAME}</span>
		</a>
		<nav class="ml-auto flex items-center gap-1.5 sm:gap-2">
			<a
				href={resolve('/review')}
				class="inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink-11 transition-colors duration-150 hover:text-ink-12 sm:h-9"
				>Review{#if dueCount > 0}<span class="pill-red font-mono tabular-nums">{dueCount} due</span>{/if}</a
			>
			<a
				href={resolve('/glossary')}
				class="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-ink-11 transition-colors duration-150 hover:text-ink-12 max-md:hidden"
				>Glossary</a
			>
			<Search />
			<ThemeToggle />
		</nav>
	</div>
</header>

<main class="mx-auto max-w-6xl px-4 pt-5 pb-20 sm:px-6 sm:pt-8 sm:pb-24">{@render children()}</main>

<footer class="mx-auto max-w-6xl border-t border-ink-6 px-4 py-6 text-center text-xs text-ink-10 sm:px-6">
	Companion drills for <cite>{BOOK_TITLE}</cite> · <a class="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>
</footer>
