<script lang="ts">
	import { displayOrder } from '#lib/shuffle.js';
	import type { Snippet } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';

	// Inline Socratic teaching step: asks ONE focused question (predict, spot a flaw, or choose under constraints),
	// probes misconceptions with a narrowing nudge on miss #1 without giving away the answer,
	// and unlocks the concise explanation/content only after the learner engages (or clicks "Just tell me").
	let {
		label = 'Reason it out first',
		prompt,
		options,
		correct,
		nudge,
		devilsAdvocate,
		children
	}: {
		label?: string;
		prompt: string;
		options: string[];
		correct: number;
		/** Narrowing counter-question shown on first wrong attempt — exposes the flaw without revealing the answer. */
		nudge: string;
		/** Optional pushback question shown after a right answer to test confidence under pressure. */
		devilsAdvocate?: { prompt: string; options: string[]; correct: number; note: string };
		children: Snippet;
	} = $props();

	let picked = $state<number | null>(null);
	let attempts = $state(0);
	let unlocked = $state(false);
	let showDa = $state(false);
	let daPicked = $state<number | null>(null);

	function choose(oi: number) {
		if (unlocked || showDa) return;
		picked = oi;
		if (oi === correct) {
			if (devilsAdvocate) showDa = true;
			else unlocked = true;
		} else {
			attempts += 1;
			if (attempts >= 2) unlocked = true;
		}
	}

	function answerDa(oi: number) {
		if (daPicked !== null) return;
		daPicked = oi;
		unlocked = true;
	}
</script>

<div class="not-prose my-6 rounded-lg bg-raised p-4 shadow-card">
	<div class="flex items-baseline justify-between gap-2">
		<span class="text-xs font-medium tracking-ui text-ink-11 uppercase">{label}</span>
		{#if !unlocked}
			<button
				type="button"
				onclick={() => (unlocked = true)}
				class="text-xs text-ink-11 underline-offset-2 hover:text-ink-12 hover:underline"
			>
				Just tell me
			</button>
		{/if}
	</div>

	<p class="mt-2 text-base text-ink-12">{prompt}</p>

	<div class="mt-3 flex flex-col gap-2">
		{#each displayOrder(options.length, prompt) as oi (oi)}
{@const opt = options[oi]}
			{@const isRight = (unlocked || showDa) && oi === correct}
			{@const isWrong = picked === oi && oi !== correct}
			<button
				type="button"
				onclick={() => choose(oi)}
				aria-disabled={unlocked || showDa}
				class={[
					'flex min-h-9 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors duration-150 ease-out max-md:min-h-11',
					!isRight && !isWrong && 'bg-raised text-ink-12 shadow-button active:scale-[.99]',
					isRight && 'badge-green',
					isWrong && 'badge-red'
				]}
			>
				<span class="flex-1">{opt}</span>
				{#if isRight}<Check class="size-4 shrink-0" aria-hidden="true" />{/if}
				{#if isWrong}<X class="size-4 shrink-0" aria-hidden="true" />{/if}
			</button>
		{/each}
	</div>

	{#if attempts === 1 && !unlocked}
		<div class="mt-3 rounded-md bg-ink-3 p-3 text-sm text-ink-12" aria-live="polite">
			<span class="font-medium text-red-11">Not quite —</span> {nudge}
			<p class="mt-1 text-xs text-ink-11">Try another answer above.</p>
		</div>
	{/if}

	{#if showDa && devilsAdvocate}
		<div class="mt-4 rounded-md bg-ink-3 p-3.5" aria-live="polite">
			<p class="text-xs font-medium text-ink-12 uppercase">Right. Now defend it</p>
			<p class="mt-1.5 text-sm text-ink-12">{devilsAdvocate.prompt}</p>
			<div class="mt-2.5 flex flex-col gap-1.5">
				{#each displayOrder(devilsAdvocate.options.length, devilsAdvocate.prompt) as di (di)}
{@const dopt = devilsAdvocate.options[di]}
					{@const dRight = daPicked !== null && di === devilsAdvocate.correct}
					{@const dWrong = daPicked === di && di !== devilsAdvocate.correct}
					<button
						type="button"
						onclick={() => answerDa(di)}
						aria-disabled={daPicked !== null}
						class={[
							'flex min-h-8 w-full items-center rounded-md px-3 py-1.5 text-left text-sm max-md:min-h-11',
							daPicked === null && 'bg-raised text-ink-12 shadow-button',
							daPicked !== null && !dRight && !dWrong && 'bg-raised text-ink-11',
							dRight && 'badge-green',
							dWrong && 'badge-red'
						]}
					>
						{dopt}
					</button>
				{/each}
			</div>
			{#if daPicked !== null}
				<p class="mt-2 text-xs text-ink-11">{devilsAdvocate.note}</p>
			{/if}
		</div>
	{/if}

	{#if unlocked}
		<div class="prose mt-4 max-w-none border-t border-ink-5 pt-4 text-sm" aria-live="polite">
			{@render children()}
		</div>
	{/if}
</div>
