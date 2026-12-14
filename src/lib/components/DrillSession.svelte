<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { tick, untrack } from 'svelte';
	import { displayOrder } from '#lib/shuffle.js';
	import { checkNumericAnswer, selectDrillQuestions, type DrillQuestion, type QuestionKind } from '#lib/questions.js';
	import { drills } from '#lib/drill-state.svelte.js';

	let {
		questions,
		title,
		fixedQueue = false,
		limit = 10,
		onOpenRecap,
		nextHref,
		nextLabel,
		eyebrow,
		recap = []
	}: {
		questions: DrillQuestion[];
		title: string;
		fixedQueue?: boolean;
		limit?: number;
		onOpenRecap?: () => void;
		nextHref?: string;
		nextLabel?: string;
		eyebrow?: string;
		recap?: { id: string; title: string; summary: string }[];
	} = $props();

	const KIND_PILL: Record<QuestionKind, { label: string; cls: string }> = {
		scenario: { label: 'Scenario', cls: 'pill-sky' },
		'edge-case': { label: 'Edge case', cls: 'pill-brand' },
		numeric: { label: 'Capacity math', cls: 'pill-sky' },
		mcq: {
			label: 'Concept',
			cls: 'rounded-full border border-ink-6 bg-ink-3 px-2.5 py-0.5 text-xs font-medium text-ink-11'
		}
	};
	const LETTERS = 'ABCDEFGHI';

	// Seed 1 on first render so prerendered HTML and hydration agree.
	let seed = $state(1);
	let queue = $state<DrillQuestion[]>([]);
	let index = $state(0);
	let picked = $state<number | null>(null);
	let numericInput = $state('');
	let numericInvalid = $state(false);
	let answered = $state(false);
	let lastCorrect = $state(false);
	let results = $state<{ q: DrillQuestion; correct: boolean }[]>([]);
	let done = $state(false);
	let numericEl = $state<HTMLInputElement | undefined>(undefined);
	let drillEl = $state<HTMLElement | undefined>(undefined);
	let feedbackEl = $state<HTMLDivElement | undefined>(undefined);

	// Due, missed and never-seen questions go first.
	function priorityIds(): Set<string> {
		const due = new Set(drills.getDueQuestions().map((d) => d.questionId));
		const weak = new Set(drills.getWeakQuestions().map((w) => w.questionId));
		return new Set(
			questions.filter((q) => due.has(q.id) || weak.has(q.id) || !drills.getQuestion(q.id)).map((q) => q.id)
		);
	}

	function start(onlyIds?: Set<string>) {
		index = 0;
		picked = null;
		numericInput = '';
		numericInvalid = false;
		answered = false;
		results = [];
		done = false;
		if (onlyIds) {
			queue = questions.filter((q) => onlyIds.has(q.id));
		} else if (fixedQueue) {
			queue = [...questions];
		} else {
			queue = selectDrillQuestions(questions, { limit, prioritizeIds: priorityIds(), seed });
		}
	}

	untrack(() => start());

	function anotherSet() {
		seed = Date.now();
		start();
	}
	function retryMissed() {
		seed = Date.now();
		start(new Set(missed.map((r) => r.q.id)));
	}

	const q = $derived<DrillQuestion | undefined>(queue[index]);
	const order = $derived(q?.options ? displayOrder(q.options.length, `${q.id}:${seed}`) : []);
	const isNumeric = $derived(Boolean(q && q.answer !== undefined && !q.options));
	const isLast = $derived(index >= queue.length - 1);
	const missed = $derived(results.filter((r) => !r.correct));
	const score = $derived(results.length - missed.length);

	async function record(correct: boolean) {
		if (!q) return;
		answered = true;
		lastCorrect = correct;
		results.push({ q, correct });
		drills.recordAnswer(q.id, q.slug, correct);
		await tick();
		if (feedbackEl) {
			const rect = feedbackEl.getBoundingClientRect();
			if (rect.bottom > window.innerHeight - 16) {
				feedbackEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			}
		}
	}

	function choose(i: number) {
		if (!q || answered || q.correct === undefined) return;
		picked = i;
		record(i === q.correct);
	}

	function submitNumeric() {
		if (!q || answered) return;
		const r = checkNumericAnswer(q, numericInput);
		if (!r.valid) {
			numericInvalid = true;
			return;
		}
		numericInvalid = false;
		record(r.correct);
	}

	function next() {
		if (!answered) return;
		if (isLast) {
			done = true;
		} else {
			index++;
			picked = null;
			numericInput = '';
			numericInvalid = false;
			answered = false;
		}
		if (drillEl && drillEl.getBoundingClientRect().top < 72) {
			drillEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey || done || !q) return;
		const el = e.target as HTMLElement | null;
		if (el?.closest('dialog, details, [role="dialog"], #quick-recap')) return;
		const typing = el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
		if (e.key === 'Enter' && answered && el !== numericEl && el?.tagName !== 'BUTTON' && el?.tagName !== 'A') {
			e.preventDefault();
			next();
			return;
		}
		if (typing) return;
		if (!answered && q.options && /^[1-9a-iA-I]$/.test(e.key)) {
			const pos = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : e.key.toLowerCase().charCodeAt(0) - 97;
			if (pos < order.length) {
				e.preventDefault();
				choose(order[pos]);
			}
		}
	}

	const pct = $derived(results.length ? Math.round((score / results.length) * 100) : 0);
	const progress = $derived(queue.length ? ((index + (answered ? 1 : 0)) / queue.length) * 100 : 0);
</script>

<svelte:window {onkeydown} />

<section bind:this={drillEl} aria-label="Drill: {title}" class="mt-4 scroll-mt-20 sm:mt-6">
	{#if !queue.length}
		<div class="rounded-xl border border-ink-6 bg-raised p-6 text-sm text-ink-11">No questions here yet.</div>
	{:else if done}
		<div class="rounded-xl border border-ink-6 bg-raised p-6 text-center sm:p-8" aria-live="polite">
			<span
				class="inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-mono text-sm font-semibold {pct >= 80
					? 'pill-green'
					: 'pill-brand'}">{pct}% accuracy</span
			>
			<p class="mt-4 font-mono text-4xl font-semibold tracking-tight text-ink-12 tabular-nums">
				{score} / {results.length}
			</p>
			<p class="mt-2 text-sm text-ink-11">
				{missed.length ? 'Missed questions were added to Review.' : 'Clean sweep. Nicely done.'}
			</p>
			<div class="mx-auto mt-5 h-1.5 max-w-xs overflow-hidden rounded-full bg-ink-4" aria-hidden="true">
				<div
					class="h-full rounded-full transition-all duration-300 ease-out {pct >= 80 ? 'bg-green-11' : 'bg-brand'}"
					style="width: {pct}%"
				></div>
			</div>
			<div class="mt-6 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:justify-center sm:gap-3">
				{#if missed.length}
					<button type="button" class="btn-brand max-sm:w-full" onclick={retryMissed}>Retry missed ({missed.length})</button>
				{/if}
				{#if !fixedQueue && questions.length > 0}
					<button type="button" class="{missed.length ? 'btn-tactile' : 'btn-brand'} max-sm:w-full" onclick={anotherSet}
						>Another {limit}</button
					>
				{/if}
				{#if nextHref && nextLabel}
					<a href={nextHref} class="btn-tactile max-sm:w-full">{nextLabel}<ArrowRight class="size-4" aria-hidden="true" /></a>
				{/if}
			</div>
			{#if recap.length}
				<div class="mt-6 border-t border-ink-6 pt-5 text-left">
					<h3 class="text-sm font-semibold text-ink-12">Today you learned</h3>
					<ol class="mt-3 flex flex-col gap-3">
						{#each recap as item, i (item.id)}
							<li class="flex gap-3">
								<span class="pt-0.5 font-mono text-xs font-semibold text-brand-ink tabular-nums"
									>{String(i + 1).padStart(2, '0')}</span
								>
								<div class="min-w-0">
									<p class="text-sm font-semibold text-ink-12">{item.title}</p>
									<p class="mt-0.5 text-sm leading-relaxed text-ink-11">{item.summary}</p>
								</div>
							</li>
						{/each}
					</ol>
				</div>
			{/if}
		</div>
	{:else if q}
		<div class="flex items-center justify-between gap-3">
			<span class="truncate font-mono text-xs font-semibold text-brand-ink uppercase">{eyebrow ?? title}</span>
			<span class="shrink-0 font-mono text-xs text-ink-11 tabular-nums">{index + 1} / {queue.length}</span>
		</div>
		<div class="mt-2">
			<div
				class="h-1.5 w-full overflow-hidden rounded-full bg-ink-4"
				role="progressbar"
				aria-label="Drill progress"
				aria-valuemin={0}
				aria-valuemax={queue.length}
				aria-valuenow={index + (answered ? 1 : 0)}
			>
				<div class="h-full rounded-full bg-brand transition-all duration-300 ease-out" style="width: {progress}%"></div>
			</div>
		</div>

		<div class="mt-3 rounded-xl border border-ink-6 bg-raised p-4 sm:mt-4 sm:p-8">
			<div class="flex flex-wrap items-center gap-2">
				<span class={KIND_PILL[q.kind].cls}>{KIND_PILL[q.kind].label}</span>
				{#if q.difficulty === 'hard'}<span class="pill-brand">Hard</span>{/if}
			</div>

			{#if q.scenarioContext}
				<div class="mt-3 rounded-lg border border-ink-6 bg-ink-3 px-3.5 py-3 text-sm leading-relaxed text-ink-11 sm:mt-4 sm:px-4 sm:py-3.5">
					{#if q.scenarioTitle}<p class="mb-1 font-mono text-xs font-semibold text-ink-12 uppercase">{q.scenarioTitle}</p>{/if}
					{q.scenarioContext}
				</div>
			{/if}

			<p class="mt-4 text-lg font-semibold leading-snug tracking-tight text-ink-12 sm:mt-5 sm:text-xl">{q.prompt}</p>

			{#if q.options}
				<ol class="mt-4 flex flex-col gap-2.5 sm:mt-6 sm:gap-3">
					{#each order as optIdx, pos (optIdx)}
						{@const isPicked = picked === optIdx}
						{@const isRight = q.correct === optIdx}
						<li>
							<button
								type="button"
								disabled={answered}
								onclick={(e) => {
									if (e.detail > 0) e.currentTarget.blur();
									choose(optIdx);
								}}
								aria-keyshortcuts="{pos + 1} {LETTERS[pos].toLowerCase()}"
								class={[
									'choice-card w-full text-left',
									answered && isRight && 'choice-right',
									answered && isPicked && !isRight && 'choice-wrong',
									answered && !isRight && !isPicked && 'opacity-55'
								]}
							>
								<span class="choice-key">
									{#if answered && isRight}<Check class="size-4" aria-label="Correct answer" />
									{:else if answered && isPicked}<X class="size-4" aria-label="Your answer" />
									{:else}{LETTERS[pos]}{/if}
								</span>
								<span class="flex-1">{q.options[optIdx]}</span>
							</button>
						</li>
					{/each}
				</ol>
			{:else if isNumeric}
				<form
					class="mt-5 flex flex-col gap-3 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center"
					onsubmit={(e) => {
						e.preventDefault();
						if (answered) next();
						else submitNumeric();
					}}
				>
					<div class="flex items-center gap-3">
						<label class="sr-only" for="drill-numeric">Your answer</label>
						<input
							id="drill-numeric"
							bind:this={numericEl}
							bind:value={numericInput}
							inputmode="decimal"
							autocomplete="off"
							readonly={answered}
							class="h-12 min-w-0 flex-1 rounded-lg border border-ink-6 bg-ink-3 px-4 font-mono text-lg font-semibold text-ink-12 tabular-nums outline-none placeholder:text-ink-10 focus:border-brand focus:bg-raised sm:w-44 sm:flex-none"
							placeholder="0"
						/>
						{#if q.unit}<span class="shrink-0 text-sm font-medium text-ink-11">{q.unit}</span>{/if}
					</div>
					{#if !answered}
						<button type="submit" class="btn-brand max-sm:w-full">Check answer</button>
					{/if}
				</form>
				{#if numericInvalid}<p class="mt-2 text-xs text-red-11">Enter a number.</p>{/if}
			{/if}

			{#if answered}
				<div bind:this={feedbackEl} class="mt-5 sm:mt-6 {lastCorrect ? 'feedback-right' : 'feedback-wrong'}" aria-live="polite">
					<p class="flex flex-wrap items-center gap-2 text-base font-semibold">
						{#if lastCorrect}
							<Check class="size-5 text-green-11" aria-hidden="true" /><span class="text-green-11">Correct!</span>
						{:else}
							<X class="size-5 text-red-11" aria-hidden="true" /><span class="text-red-11">Not quite</span>
						{/if}
						{#if isNumeric}
							<span class="text-sm font-normal text-ink-11"
								>Expected <span class="font-mono font-semibold text-ink-12 tabular-nums">{q.answer?.toLocaleString()}</span
								>{q.unit ? ` ${q.unit}` : ''}</span
							>
						{/if}
					</p>
					<p class="mt-2 text-sm leading-relaxed text-ink-12">{q.explanation}</p>
					<div class="mt-4 flex flex-col gap-2.5 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
						<button type="button" class="btn-brand max-sm:w-full" onclick={next}>
							{isLast ? 'See results' : 'Continue'}<span
								class="rounded bg-ink-12/15 px-1.5 py-0.5 font-mono text-2xs max-md:hidden">Enter</span
							>
						</button>
						{#if onOpenRecap}
							<button
								type="button"
								class="btn-tactile max-sm:w-full"
								onclick={(e) => {
									if (e.detail > 0) e.currentTarget.blur();
									onOpenRecap();
								}}>Quick recap</button
							>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</section>
