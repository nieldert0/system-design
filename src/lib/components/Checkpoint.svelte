<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';

	let {
		prompt,
		answer,
		unit = '',
		tolerance = 0.2,
		nudge,
		explanation
	}: {
		prompt: string;
		answer: number;
		unit?: string;
		tolerance?: number;
		nudge: string;
		explanation: string;
	} = $props();

	let raw = $state('');
	let attempts = $state(0);
	let solved = $state(false);
	let revealed = $state(false);

	function check() {
		const cleaned = raw.trim().replace(/,/g, '');
		const n = Number(cleaned);
		if (!cleaned || Number.isNaN(n)) return;
		const delta = Math.abs(n - answer);
		const allowed = answer === 0 ? tolerance : Math.abs(answer) * tolerance;
		if (delta <= allowed) {
			solved = true;
			revealed = true;
		} else {
			attempts += 1;
			if (attempts >= 2) revealed = true;
		}
	}
</script>

<div class="not-prose my-6 rounded-lg bg-raised p-4 shadow-card">
	<p class="text-xs font-medium tracking-ui text-ink-11 uppercase">Try the estimate first</p>
	<p class="mt-1.5 text-sm text-ink-12">{prompt}</p>

	{#if !revealed}
		<form
			class="mt-3 flex flex-wrap items-center gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				check();
			}}
		>
			<input
				type="text"
				inputmode="decimal"
				bind:value={raw}
				placeholder="Your estimate"
				aria-label="Numeric estimate"
				class="h-8 w-36 rounded-md bg-ink-3 px-2.5 font-mono text-sm tabular-nums text-ink-12 placeholder:text-ink-10 max-md:h-11"
			/>
			{#if unit}<span class="font-mono text-xs text-ink-11">{unit}</span>{/if}
			<button
				type="submit"
				class="h-8 rounded-md bg-primary px-3 text-sm tracking-ui text-primary-foreground transition-transform duration-150 ease-out active:scale-95 max-md:h-11"
			>
				Check
			</button>
			<button
				type="button"
				onclick={() => (revealed = true)}
				class="h-8 rounded-md bg-raised px-3 text-sm tracking-ui text-ink-11 shadow-button transition-transform duration-150 ease-out hover:text-ink-12 active:scale-95 max-md:h-11"
			>
				Just tell me
			</button>
		</form>
		{#if attempts === 1}
			<p class="mt-2.5 text-sm text-ink-11" aria-live="polite">
				<span class="text-red-11">Not quite —</span> {nudge}
			</p>
		{/if}
	{:else}
		<div class="mt-3 flex items-start gap-2 rounded-md bg-ink-3 p-3 text-sm" aria-live="polite">
			{#if solved}
				<Check class="mt-0.5 size-4 shrink-0 text-green-11" aria-hidden="true" />
			{:else}
				<X class="mt-0.5 size-4 shrink-0 text-red-11" aria-hidden="true" />
			{/if}
			<div class="min-w-0 flex-1">
				<p class="font-mono text-xs tabular-nums text-ink-12">
					{solved ? 'Right' : 'Answer'}: {answer}{unit ? ` ${unit}` : ''}
				</p>
				<p class="mt-1 text-ink-11">{explanation}</p>
			</div>
		</div>
	{/if}
</div>
