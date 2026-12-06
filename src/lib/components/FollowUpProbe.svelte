<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		question = '',
		children
	}: {
		question?: string;
		children: Snippet;
	} = $props();

	let revealed = $state(false);
	let notes = $state('');
</script>

<div class="not-prose my-4 rounded-lg bg-raised p-4 shadow-card">
	{#if question}
		<h3 class="text-base font-medium tracking-ui text-ink-12">{question}</h3>
	{/if}
	{#if !revealed}
		<textarea
			bind:value={notes}
			rows="2"
			placeholder="Commit to a 1-sentence answer before revealing..."
			aria-label="Your answer before revealing"
			class="mt-3 w-full rounded-md bg-ink-3 p-2.5 text-sm text-ink-12 placeholder:text-ink-10"
		></textarea>
		<div class="mt-2.5 flex items-center gap-2">
			<button
				type="button"
				onclick={() => (revealed = true)}
				class="h-8 rounded-md bg-primary px-3 text-xs tracking-ui text-primary-foreground transition-transform duration-150 ease-out active:scale-95 max-md:h-11"
			>
				{notes.trim() ? 'Check against answer' : 'Reveal answer'}
			</button>
		</div>
	{:else}
		{#if notes.trim()}
			<div class="mt-3 rounded-md bg-ink-3 p-3 text-xs text-ink-11">
				<span class="font-medium text-ink-12">Your take:</span> {notes}
			</div>
		{/if}
		<div class="prose mt-3 max-w-none text-sm">
			{@render children()}
		</div>
	{/if}
</div>
