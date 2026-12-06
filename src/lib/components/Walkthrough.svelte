<script lang="ts">
	import type { Snippet } from 'svelte';
	import Diagram from './Diagram.svelte';

	// Step-by-step animated diagram. Play, Step and Reset; CSS transitions only.
	// Under reduced motion there is no Play and no movement: Step swaps states at once.
	let {
		title,
		desc,
		viewBox,
		steps,
		heading,
		dwell = () => 2600,
		children
	}: {
		title: string;
		desc: string;
		viewBox: string;
		steps: string[];
		heading?: string; // visible label above the diagram, e.g. "Case B · Cache miss"
		dwell?: (step: number) => number; // ms each step stays up while playing; long enough to read the caption
		children: Snippet<[number, boolean]>; // (step, started): before the first press, draw the empty diagram
	} = $props();

	let step = $state(0);
	let playing = $state(false);
	// Nothing moves until the reader presses Play or Step; Reset returns to this still state.
	let started = $state(false);
	let reduced = $state(false);
	const last = $derived(step === steps.length - 1);

	$effect(() => {
		const mq = matchMedia('(prefers-reduced-motion: reduce)');
		reduced = mq.matches;
		const on = () => (reduced = mq.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});

	$effect(() => {
		if (!playing || reduced) return;
		const t = setTimeout(() => {
			if (step < steps.length - 1) step++;
			else playing = false;
		}, dwell(step));
		return () => clearTimeout(t);
	});

	const btn =
		'h-8 rounded-md px-3 text-sm tracking-ui transition-transform duration-150 ease-out active:scale-[.97] disabled:opacity-60 max-md:h-11';
</script>

<div class="walkthrough not-prose my-8" class:reduced={reduced || !started}>
	{#if heading}<p class="mb-2 text-sm font-medium tracking-ui text-ink-12">{heading}</p>{/if}
	<Diagram {title} desc={started ? `${desc} Step ${step + 1} of ${steps.length}: ${steps[step]}` : desc} {viewBox} fit>
		{@render children(step, started)}
	</Diagram>
	<div class="mt-3 flex flex-wrap items-center gap-2">
		{#if !reduced}
			<button
				type="button"
				class="{btn} bg-primary text-primary-foreground"
				onclick={() => {
					if (!started) {
						started = true;
						playing = true;
						return;
					}
					if (last) step = 0;
					playing = !playing;
				}}>{playing ? 'Pause' : 'Play'}</button
			>
		{/if}
		<button
			type="button"
			class="{btn} bg-raised text-ink-12 shadow-button"
			disabled={started && last}
			onclick={() => {
				playing = false;
				if (started) step++;
				started = true;
			}}>Step</button
		>
		<button
			type="button"
			class="{btn} bg-raised text-ink-12 shadow-button"
			disabled={!started}
			onclick={() => {
				playing = false;
				started = false;
				step = 0;
			}}>Reset</button
		>
		<span class="text-xs text-ink-11">{started ? `Step ${step + 1} of ${steps.length}` : `${steps.length} steps`}</span>
	</div>
	<p aria-live="polite" class="mt-2 min-h-[3lh] text-sm {started ? 'text-ink-12' : 'text-ink-11'}">{started ? steps[step] : 'Press Play to walk through it, or Step to go one step at a time.'}</p>
</div>
