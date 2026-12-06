<script lang="ts">
	import { displayOrder } from '#lib/shuffle.js';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { mastery } from '#lib/mastery-state.svelte.js';
	import type { DiagnosticResult } from '#lib/mastery.js';
	import type {
		CapstoneStage,
		Difficulty,
		NarrowingFollowUp,
		TutorBank,
		TutorProbe
	} from '#lib/tutor.js';
	import SkillMap from './SkillMap.svelte';
	import StateTransferDialog from './StateTransferDialog.svelte';

	let {
		slug,
		title,
		bank,
		onOpenReference
	}: {
		slug: string;
		title: string;
		bank: TutorBank;
		onOpenReference?: (anchor?: string) => void;
	} = $props();

	const subskillIds = $derived(bank.subskills.map((s) => s.id));
	const mod = $derived(mastery.getModule(slug));
	const placed = $derived(mod?.placed === true);
	const allAtTarget = $derived(mastery.allAtTarget(slug, subskillIds));
	const mastered = $derived(mastery.isMastered(slug, subskillIds));

	// UI state
	let showMap = $state(false);
	let transferOpen = $state(false);
	let difficulty = $state<Difficulty>('standard');
	let turnCount = $state(0);
	let levelNotice = $state<string | null>(null);
	let lastExplanationSubskill = $state<string | null>(null);
	let recentProbeIds = $state<string[]>([]);

	// Diagnostic state
	let diagIndex = $state(0);
	let diagResults = $state<DiagnosticResult[]>([]);
	let diagJustPlaced = $state(false);

	// Active probe state
	let activeProbe = $state<TutorProbe | null>(null);
	let activeIsReview = $state(false);
	let introSubskillId = $state<string | null>(null);
	let seenIntros = $state<string[]>([]);
	let attempts = $state(0);
	let usedAssist = $state(false);
	let numericInput = $state('');
	let activeFollowUp = $state<NarrowingFollowUp | null>(null);
	let followUpPicked = $state<number | null>(null);
	let pendingDevilsAdvocate = $state(false);
	let daPicked = $state<number | null>(null);
	let stepOutcome = $state<'correct' | 'explained' | null>(null);
	let lastWrongOption = $state<number | null>(null);

	// Level 5 Teach-it state
	let teachSubskillId = $state<string | null>(null);
	let teachDraft = $state('');
	let teachRubricChecked = $state<boolean[]>([]);
	let teachStage = $state<'write' | 'rubric' | 'flaw' | 'done'>('write');
	let teachFlawPicked = $state<number | null>(null);

	// Capstone state
	type CapstoneItem =
		| { kind: 'probe'; subskill: string; probe: TutorProbe }
		| { kind: 'integrative'; stageIndex: number; stage: CapstoneStage };
	let inCapstone = $state(false);
	let capstoneQueue = $state<CapstoneItem[]>([]);
	let capstoneIdx = $state(0);
	let capstoneInput = $state('');
	let capstoneCorrect = $state(0);
	let capstoneMissed = $state<string[]>([]);
	let capstoneIntegrativeMissed = $state(false);
	let capstoneSummary = $state<{ passed: boolean; score: number; total: number; missed: string[] } | null>(null);

	// Reset local session state if module slug changes
	$effect(() => {
		void slug;
		diagIndex = 0;
		diagResults = [];
		diagJustPlaced = false;
		activeProbe = null;
		introSubskillId = null;
		seenIntros = [];
		teachSubskillId = null;
		inCapstone = false;
		capstoneSummary = null;
		levelNotice = null;
		turnCount = 0;
		recentProbeIds = [];
	});

	function subskillTitle(id: string): string {
		return bank.subskills.find((s) => s.id === id)?.title ?? id;
	}

	function answerDiagnostic(optionIndex: number) {
		const q = bank.diagnostic[diagIndex];
		const next: DiagnosticResult[] = [
			...diagResults,
			{ subskills: q.subskills, difficulty: q.difficulty, correct: optionIndex === q.correct }
		];
		diagResults = next;
		if (diagIndex + 1 < bank.diagnostic.length) {
			diagIndex += 1;
		} else {
			mastery.placeFromDiagnostic(slug, subskillIds, next);
			diagJustPlaced = true;
			showMap = true;
		}
	}

	function resetProbeUi() {
		attempts = 0;
		usedAssist = false;
		numericInput = '';
		activeFollowUp = null;
		followUpPicked = null;
		pendingDevilsAdvocate = false;
		daPicked = null;
		stepOutcome = null;
		lastWrongOption = null;
	}

	function pickNextStep(overrideFocus?: string) {
		diagJustPlaced = false;
		teachSubskillId = null;
		resetProbeUi();

		const currentMod = mastery.getModule(slug);
		if (!currentMod) return;
		const target = currentMod.target;
		const focus = overrideFocus ?? currentMod.currentFocus ?? subskillIds.find((id) => (currentMod.subskills[id]?.level ?? 0) < target);

		// Interleave spaced review every 4th turn without warning
		if (!overrideFocus && turnCount > 0 && turnCount % 4 === 0) {
			const reviewCandidates = subskillIds.filter(
				(id) => id !== focus && (currentMod.subskills[id]?.level ?? 0) >= 2
			);
			if (reviewCandidates.length) {
				const revSid = reviewCandidates[turnCount % reviewCandidates.length];
				const revProbes = bank.probes.filter((p) => p.subskill === revSid);
				if (revProbes.length) {
					const chosen = revProbes.find((p) => !recentProbeIds.includes(p.id)) ?? revProbes[0];
					activeProbe = chosen;
					activeIsReview = true;
					return;
				}
			}
		}

		if (!focus) {
			activeProbe = null;
			return;
		}

		const sp = currentMod.subskills[focus];
		const def = bank.subskills.find((s) => s.id === focus);
		// Introduce genuinely new material in 2-3 sentences when learner is at Level 0-1, then immediately question.
		if (def?.intro && (sp?.level ?? 0) <= 1 && !seenIntros.includes(focus)) {
			introSubskillId = focus;
			activeProbe = null;
			return;
		}
		introSubskillId = null;
		// If pushing for Level 5 and already at Level 4 with DA done, launch Teach-it check
		if (target === 5 && sp && sp.level >= 4 && sp.devilsAdvocatePassed && !sp.teachItPassed && bank.teachIt[focus]) {
			activeProbe = null;
			teachSubskillId = focus;
			teachDraft = '';
			teachRubricChecked = bank.teachIt[focus].rubric.map(() => false);
			teachStage = 'write';
			teachFlawPicked = null;
			return;
		}

		const pool = bank.probes.filter((p) => p.subskill === focus);
		// Prefer probes not recently seen, matching difficulty, or having an unpassed DA when targeting Level 5
		const unseen = pool.filter((p) => !recentProbeIds.includes(p.id));
		const candidates = unseen.length ? unseen : pool;
		let chosen: TutorProbe | undefined;
		if (target === 5 && sp && sp.level >= 4 && !sp.devilsAdvocatePassed) {
			chosen = candidates.find((p) => Boolean(p.devilsAdvocate));
		}
		chosen ??= candidates.find((p) => p.difficulty === difficulty) ?? candidates[0];
		activeProbe = chosen ?? null;
		activeIsReview = false;
	}

	function checkNumericMatch(probe: Extract<TutorProbe, { type: 'numeric' }>, val: number): boolean {
		const tol = probe.tolerance ?? 0.15;
		const allowed = probe.answer === 0 ? tol : Math.abs(probe.answer) * tol;
		return Math.abs(val - probe.answer) <= allowed;
	}

	function finalizeCorrect(probe: TutorProbe) {
		const unprompted = activeIsReview || lastExplanationSubskill !== probe.subskill;
		const res = mastery.recordProbeAttempt(
			slug,
			probe.subskill,
			probe.id,
			{ correct: true, assisted: usedAssist, unprompted, isReview: activeIsReview, angle: probe.angle },
			subskillIds
		);
		recentProbeIds = [...recentProbeIds.slice(-6), probe.id];
		if (lastExplanationSubskill === probe.subskill) lastExplanationSubskill = null;
		turnCount += 1;
		if (res.promoted) {
			levelNotice = `${subskillTitle(probe.subskill)} -> ${res.level}/5`;
			showMap = true;
		} else {
			levelNotice = null;
		}
		stepOutcome = 'correct';
	}

	function submitChoice(optionIndex: number) {
		if (!activeProbe || activeProbe.type !== 'choice' || stepOutcome || pendingDevilsAdvocate || activeFollowUp) return;
		if (optionIndex === activeProbe.correct) {
			const sp = mod?.subskills[activeProbe.subskill];
			if (activeProbe.devilsAdvocate && !usedAssist && (!sp?.devilsAdvocatePassed || (sp?.level ?? 0) >= 3)) {
				pendingDevilsAdvocate = true;
			} else {
				finalizeCorrect(activeProbe);
			}
			return;
		}

		// Wrong choice
		attempts += 1;
		usedAssist = true;
		lastWrongOption = optionIndex;
		const opt = activeProbe.options[optionIndex];
		const res = mastery.recordProbeAttempt(
			slug,
			activeProbe.subskill,
			activeProbe.id,
			{
				correct: false,
				assisted: true,
				unprompted: false,
				// Only the first miss is the review; a second try on the same probe must not demote again.
				isReview: activeIsReview && attempts === 1,
				angle: activeProbe.angle,
				misconceptionTag: opt.misconceptionTag
			},
			subskillIds
		);
		if (res.demoted) {
			levelNotice = `Review missed: ${subskillTitle(activeProbe.subskill)} lowered to ${res.level}/5`;
			showMap = true;
		}

		if (attempts >= 2 || !opt.followUp) {
			lastExplanationSubskill = activeProbe.subskill;
			recentProbeIds = [...recentProbeIds.slice(-6), activeProbe.id];
			turnCount += 1;
			stepOutcome = 'explained';
		} else {
			activeFollowUp = opt.followUp;
			followUpPicked = null;
		}
	}

	function submitNumeric() {
		if (!activeProbe || activeProbe.type !== 'numeric' || stepOutcome || pendingDevilsAdvocate || activeFollowUp) return;
		const cleaned = numericInput.trim().replace(/,/g, '');
		const val = Number(cleaned);
		if (!cleaned || Number.isNaN(val)) return;

		if (checkNumericMatch(activeProbe, val)) {
			const sp = mod?.subskills[activeProbe.subskill];
			if (activeProbe.devilsAdvocate && !usedAssist && (!sp?.devilsAdvocatePassed || (sp?.level ?? 0) >= 3)) {
				pendingDevilsAdvocate = true;
			} else {
				finalizeCorrect(activeProbe);
			}
			return;
		}

		attempts += 1;
		usedAssist = true;
		const matched = (activeProbe.misconceptions ?? []).find(
			(m) => (m.min === undefined || val >= m.min) && (m.max === undefined || val <= m.max)
		);
		const res = mastery.recordProbeAttempt(
			slug,
			activeProbe.subskill,
			activeProbe.id,
			{
				correct: false,
				assisted: true,
				unprompted: false,
				// Only the first miss is the review; a second try on the same probe must not demote again.
				isReview: activeIsReview && attempts === 1,
				angle: activeProbe.angle,
				misconceptionTag: matched?.tag
			},
			subskillIds
		);
		if (res.demoted) {
			levelNotice = `Review missed: ${subskillTitle(activeProbe.subskill)} lowered to ${res.level}/5`;
			showMap = true;
		}

		if (attempts >= 2) {
			lastExplanationSubskill = activeProbe.subskill;
			recentProbeIds = [...recentProbeIds.slice(-6), activeProbe.id];
			turnCount += 1;
			stepOutcome = 'explained';
		} else {
			activeFollowUp = matched?.followUp ?? activeProbe.defaultFollowUp;
			followUpPicked = null;
		}
	}

	function answerFollowUp(oi: number) {
		if (!activeFollowUp || followUpPicked !== null) return;
		followUpPicked = oi;
	}

	function returnFromFollowUp() {
		activeFollowUp = null;
		followUpPicked = null;
		numericInput = '';
	}

	function answerDevilsAdvocate(oi: number) {
		if (!activeProbe?.devilsAdvocate || daPicked !== null) return;
		daPicked = oi;
		const passed = oi === activeProbe.devilsAdvocate.correct;
		mastery.recordDevilsAdvocate(slug, activeProbe.subskill, passed, subskillIds);
		finalizeCorrect(activeProbe);
	}

	function justTellMe() {
		if (!activeProbe) return;
		usedAssist = true;
		activeFollowUp = null;
		pendingDevilsAdvocate = false;
		lastExplanationSubskill = activeProbe.subskill;
		recentProbeIds = [...recentProbeIds.slice(-6), activeProbe.id];
		turnCount += 1;
		stepOutcome = 'explained';
	}

	function shiftDifficulty(dir: 'easier' | 'harder') {
		const order: Difficulty[] = ['easy', 'standard', 'hard'];
		const i = order.indexOf(difficulty);
		difficulty = order[Math.max(0, Math.min(order.length - 1, i + (dir === 'harder' ? 1 : -1)))];
	}

	function completeTeachItFlaw(oi: number) {
		if (!teachSubskillId || teachFlawPicked !== null) return;
		teachFlawPicked = oi;
		const check = bank.teachIt[teachSubskillId];
		const allRubric = teachRubricChecked.every(Boolean);
		const passed = allRubric && oi === check.flawCheck.correct;
		const lv = mastery.recordTeachIt(slug, teachSubskillId, passed, subskillIds);
		if (passed) {
			levelNotice = `${subskillTitle(teachSubskillId)} -> ${lv}/5 (full mastery)`;
			showMap = true;
		}
		teachStage = 'done';
	}

	function startCapstone() {
		const probeItems: CapstoneItem[] = bank.subskills
			.map((s) => {
				const pool = bank.probes.filter((p) => p.subskill === s.id);
				const probe = pool[pool.length - 1];
				return probe ? ({ kind: 'probe', subskill: s.id, probe } as const) : null;
			})
			.filter((x): x is Extract<CapstoneItem, { kind: 'probe' }> => x !== null);
		const stageItems: CapstoneItem[] = bank.capstone.stages.map((stage, stageIndex) => ({
			kind: 'integrative',
			stageIndex,
			stage
		}));
		capstoneQueue = [...probeItems, ...stageItems];
		capstoneIdx = 0;
		capstoneInput = '';
		capstoneCorrect = 0;
		capstoneMissed = [];
		capstoneIntegrativeMissed = false;
		capstoneSummary = null;
		inCapstone = true;
		activeProbe = null;
		teachSubskillId = null;
	}

	function advanceCapstone(isRight: boolean, missedSubskill?: string, isIntegrative = false) {
		if (isRight) capstoneCorrect += 1;
		else {
			if (missedSubskill && !capstoneMissed.includes(missedSubskill)) capstoneMissed = [...capstoneMissed, missedSubskill];
			if (isIntegrative) capstoneIntegrativeMissed = true;
		}
		capstoneInput = '';
		if (capstoneIdx + 1 < capstoneQueue.length) {
			capstoneIdx += 1;
		} else {
			const total = capstoneQueue.length;
			const passed = total > 0 && capstoneCorrect / total >= 0.85 && !capstoneIntegrativeMissed;
			const missed = passed
				? []
				: capstoneMissed.length
					? capstoneMissed
					: bank.capstone.subskills.slice(0, 1);
			mastery.recordCapstone(slug, passed, missed, subskillIds);
			capstoneSummary = { passed, score: capstoneCorrect, total, missed };
			showMap = true;
		}
	}

	function submitCapstoneChoice(oi: number) {
		const item = capstoneQueue[capstoneIdx];
		if (!item) return;
		if (item.kind === 'probe' && item.probe.type === 'choice') {
			advanceCapstone(oi === item.probe.correct, item.subskill, false);
		} else if (item.kind === 'integrative' && item.stage.type === 'choice') {
			advanceCapstone(oi === item.stage.correct, bank.capstone.subskills[0], true);
		}
	}

	function submitCapstoneNumeric() {
		const item = capstoneQueue[capstoneIdx];
		const cleaned = capstoneInput.trim().replace(/,/g, '');
		const val = Number(cleaned);
		if (!item || !cleaned || Number.isNaN(val)) return;
		if (item.kind === 'probe' && item.probe.type === 'numeric') {
			advanceCapstone(checkNumericMatch(item.probe, val), item.subskill, false);
		} else if (item.kind === 'integrative' && item.stage.type === 'numeric') {
			const tol = item.stage.tolerance ?? 0.2;
			const allowed = item.stage.answer === 0 ? tol : Math.abs(item.stage.answer) * tol;
			advanceCapstone(Math.abs(val - item.stage.answer) <= allowed, bank.capstone.subskills[0], true);
		}
	}
</script>

<section class="mt-6 flex flex-col gap-6" aria-label="Socratic tutor for {title}">
	<!-- Learner command bar -->
	<div class="flex flex-wrap items-center gap-2">
		<button
			type="button"
			onclick={() => (showMap = !showMap)}
			class="h-8 rounded-md bg-raised px-3 text-xs tracking-ui text-ink-12 shadow-button transition-transform duration-150 ease-out active:scale-95 max-md:h-11"
		>
			{showMap ? 'Hide progress' : 'Show progress'}
		</button>
		{#if placed && !inCapstone}
			<div class="inline-flex items-center rounded-md bg-ink-3 p-0.5 text-xs">
				<button
					type="button"
					onclick={() => shiftDifficulty('easier')}
					disabled={difficulty === 'easy'}
					class="h-7 rounded-sm px-2 text-ink-11 hover:text-ink-12 disabled:opacity-40"
				>
					Easier
				</button>
				<span class="px-1.5 font-mono text-ink-12">{difficulty}</span>
				<button
					type="button"
					onclick={() => shiftDifficulty('harder')}
					disabled={difficulty === 'hard'}
					class="h-7 rounded-sm px-2 text-ink-11 hover:text-ink-12 disabled:opacity-40"
				>
					Harder
				</button>
			</div>
		{/if}
		<button
			type="button"
			onclick={() => (transferOpen = true)}
			class="h-8 rounded-md bg-raised px-3 text-xs tracking-ui text-ink-12 shadow-button transition-transform duration-150 ease-out active:scale-95 max-md:h-11"
		>
			Save / Resume
		</button>
		{#if placed}
			<button
				type="button"
				onclick={() => {
					mastery.resetModule(slug);
					diagIndex = 0;
					diagResults = [];
					activeProbe = null;
					inCapstone = false;
					capstoneSummary = null;
					showMap = false;
				}}
				class="ml-auto h-8 rounded-md px-2.5 text-xs text-ink-11 hover:text-ink-12 max-md:h-11"
			>
				Restart diagnostic
			</button>
		{/if}
	</div>

	{#if levelNotice}
		<p class="rounded-md bg-ink-3 px-3 py-2 font-mono text-xs text-ink-12" aria-live="polite">{levelNotice}</p>
	{/if}

	{#if showMap}
		<SkillMap
			{title}
			subskills={bank.subskills}
			progress={mod}
			interactive={placed && !inCapstone}
			onselect={(sid) => {
				mastery.setFocus(slug, sid);
				pickNextStep(sid);
			}}
			ontarget={(t) => mastery.setTarget(slug, t, subskillIds)}
		/>
	{/if}

	<!-- PHASE 1: DIAGNOSTIC PLACEMENT -->
	{#if !placed}
		{@const q = bank.diagnostic[diagIndex]}
		<div class="rounded-lg bg-raised p-5 shadow-card">
			<div class="flex items-baseline justify-between gap-2 text-xs text-ink-11">
				<span class="font-medium uppercase">Diagnostic placement</span>
				<span class="font-mono tabular-nums">Question {diagIndex + 1} of {bank.diagnostic.length}</span>
			</div>
			{#if diagIndex === 0}
				<p class="mt-2 text-sm text-ink-11">
					I'll ask {bank.diagnostic.length} questions, one at a time, to see what you already know before we begin. No hints yet.
				</p>
			{/if}
			<p class="mt-4 text-base text-ink-12">{q.prompt}</p>
			<div class="mt-4 flex flex-col gap-2">
				{#each displayOrder(q.options.length, q.id) as oi (oi)}
{@const option = q.options[oi]}
					<button
						type="button"
						onclick={() => answerDiagnostic(oi)}
						class="flex min-h-9 w-full items-center rounded-md bg-raised shadow-button px-3 py-2 text-left text-sm text-ink-12 transition-colors duration-150 ease-out active:scale-99 max-md:min-h-11"
					>
						{option}
					</button>
				{/each}
			</div>
		</div>

	<!-- PHASE 4: FINAL MIXED ASSESSMENT (CAPSTONE) -->
	{:else if inCapstone}
		{#if capstoneSummary}
			<div class="rounded-lg bg-raised p-5 shadow-card" aria-live="polite">
				<p class={['text-base font-medium', capstoneSummary.passed ? 'text-green-11' : 'text-red-11']}>
					{capstoneSummary.passed
						? `Mastered (${capstoneSummary.score}/${capstoneSummary.total}).`
						: `Not yet (${capstoneSummary.score}/${capstoneSummary.total}) — back to the loop.`}
				</p>
				<p class="mt-2 text-sm text-ink-11">
					{#if capstoneSummary.passed}
						Every subskill met your target and you cleared the integrative scenario. Earlier subskills will resurface later as spaced reviews.
					{:else}
						Weakest areas lowered for revisit: {capstoneSummary.missed.map(subskillTitle).join(', ')}.
					{/if}
				</p>
				<div class="mt-4 flex flex-wrap gap-2">
					<button
						type="button"
						onclick={() => {
							inCapstone = false;
							capstoneSummary = null;
							if (!mastered) pickNextStep();
						}}
						class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
					>
						{capstoneSummary.passed ? 'View skill map' : 'Return to focus'}
					</button>
				</div>
			</div>
		{:else}
			{@const item = capstoneQueue[capstoneIdx]}
			<div class="rounded-lg bg-raised p-5 shadow-card">
				<div class="flex items-baseline justify-between gap-2 text-xs text-ink-11">
					<span class="font-medium uppercase">
						{item.kind === 'integrative' ? `Integrative · ${bank.capstone.title}` : 'Final mixed assessment'}
					</span>
					<span class="font-mono tabular-nums">{capstoneIdx + 1} / {capstoneQueue.length}</span>
				</div>
				{#if item.kind === 'integrative' && item.stageIndex === 0}
					<p class="mt-3 rounded-md bg-ink-3 p-3 text-sm text-ink-11">{bank.capstone.scenario}</p>
				{/if}

				{#if item.kind === 'probe'}
					<p class="mt-4 text-base text-ink-12">{item.probe.prompt}</p>
					{#if item.probe.type === 'choice'}
						<div class="mt-4 flex flex-col gap-2">
							{#each displayOrder(item.probe.options.length, item.probe.id) as oi (oi)}
{@const opt = item.probe.options[oi]}
								<button
									type="button"
									onclick={() => submitCapstoneChoice(oi)}
									class="flex min-h-9 w-full items-center rounded-md bg-raised shadow-button px-3 py-2 text-left text-sm text-ink-12 transition-colors duration-150 max-md:min-h-11"
								>
									{opt.text}
								</button>
							{/each}
						</div>
					{:else}
						<form
							class="mt-4 flex flex-wrap items-center gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								submitCapstoneNumeric();
							}}
						>
							<input
								type="text"
								inputmode="decimal"
								bind:value={capstoneInput}
								placeholder="Your number"
								class="h-9 w-40 rounded-md bg-ink-3 px-3 font-mono text-sm tabular-nums text-ink-12 max-md:h-11"
							/>
							{#if item.probe.unit}<span class="font-mono text-xs text-ink-11">{item.probe.unit}</span>{/if}
							<button type="submit" class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11">
								Submit
							</button>
						</form>
					{/if}
				{:else}
					<p class="mt-4 text-base text-ink-12">{item.stage.prompt}</p>
					{#if item.stage.type === 'choice'}
						<div class="mt-4 flex flex-col gap-2">
							{#each displayOrder(item.stage.options.length, item.stage.prompt) as oi (oi)}
{@const opt = item.stage.options[oi]}
								<button
									type="button"
									onclick={() => submitCapstoneChoice(oi)}
									class="flex min-h-9 w-full items-center rounded-md bg-raised shadow-button px-3 py-2 text-left text-sm text-ink-12 transition-colors duration-150 max-md:min-h-11"
								>
									{opt}
								</button>
							{/each}
						</div>
					{:else}
						<form
							class="mt-4 flex flex-wrap items-center gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								submitCapstoneNumeric();
							}}
						>
							<input
								type="text"
								inputmode="decimal"
								bind:value={capstoneInput}
								placeholder="Your number"
								class="h-9 w-40 rounded-md bg-ink-3 px-3 font-mono text-sm tabular-nums text-ink-12 max-md:h-11"
							/>
							{#if item.stage.unit}<span class="font-mono text-xs text-ink-11">{item.stage.unit}</span>{/if}
							<button type="submit" class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11">
								Submit
							</button>
						</form>
					{/if}
				{/if}
			</div>
		{/if}

	<!-- PHASE 3: LEVEL 5 TEACH-IT CHECK -->
	{:else if teachSubskillId && bank.teachIt[teachSubskillId]}
		{@const ti = bank.teachIt[teachSubskillId]}
		<div class="rounded-lg bg-raised p-5 shadow-card">
			<p class="text-xs font-medium text-ink-11 uppercase">Level 5 · Teach it · {subskillTitle(teachSubskillId)}</p>
			<p class="mt-3 text-base text-ink-12">{ti.prompt}</p>

			{#if teachStage === 'write'}
				<textarea
					bind:value={teachDraft}
					rows="4"
					placeholder="Explain this clearly in 2-4 sentences as if teaching a teammate..."
					class="mt-3 w-full rounded-md bg-ink-3 p-3 text-sm text-ink-12 placeholder:text-ink-10"
				></textarea>
				<button
					type="button"
					disabled={teachDraft.trim().length < 20}
					onclick={() => (teachStage = 'rubric')}
					class="mt-3 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground disabled:opacity-50 max-md:h-11"
				>
					Audit against rubric
				</button>
			{:else if teachStage === 'rubric'}
				<div class="mt-3 rounded-md bg-ink-3 p-3 text-sm text-ink-11">
					<span class="font-medium text-ink-12">Your explanation:</span> {teachDraft}
				</div>
				<p class="mt-4 text-xs font-medium text-ink-11 uppercase">Be strict — check only what you explicitly stated:</p>
				<div class="mt-2 flex flex-col gap-2">
					{#each ti.rubric as criterion, ci (ci)}
						<label class="flex cursor-pointer items-start gap-2.5 text-sm text-ink-12">
							<input
								type="checkbox"
								checked={teachRubricChecked[ci]}
								onchange={() => (teachRubricChecked = teachRubricChecked.with(ci, !teachRubricChecked[ci]))}
								class="mt-1"
							/>
							<span>{criterion}</span>
						</label>
					{/each}
				</div>
				<button
					type="button"
					onclick={() => (teachStage = 'flaw')}
					class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>
					Continue to accuracy check
				</button>
			{:else}
				<p class="mt-4 text-sm font-medium text-ink-12">{ti.flawCheck.prompt}</p>
				<div class="mt-3 flex flex-col gap-2">
					{#each displayOrder(ti.flawCheck.options.length, ti.flawCheck.prompt) as oi (oi)}
{@const opt = ti.flawCheck.options[oi]}
						{@const isRight = teachFlawPicked !== null && oi === ti.flawCheck.correct}
						{@const isWrong = teachFlawPicked === oi && oi !== ti.flawCheck.correct}
						<button
							type="button"
							onclick={() => completeTeachItFlaw(oi)}
							aria-disabled={teachFlawPicked !== null}
							class={[
								'flex min-h-9 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm max-md:min-h-11',
								teachFlawPicked === null && 'bg-raised text-ink-12 shadow-button active:scale-[.99]',
								teachFlawPicked !== null && !isRight && !isWrong && 'bg-raised text-ink-11 shadow-button',
								isRight && 'badge-green',
								isWrong && 'badge-red'
							]}
						>
							<span class="flex-1">{opt}</span>
						</button>
					{/each}
				</div>
				{#if teachStage === 'done'}
					<p class="mt-3 text-sm text-ink-11" aria-live="polite">{ti.flawCheck.explanation}</p>
					<button
						type="button"
						onclick={() => pickNextStep()}
						class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
					>
						Next
					</button>
				{/if}
			{/if}
		</div>

	<!-- NEW CONCEPT INTRO (Level 0-1 only: 2-3 sentences before questioning) -->
	{:else if introSubskillId}
		{@const def = bank.subskills.find((s) => s.id === introSubskillId)}
		<div class="rounded-lg bg-raised p-5 shadow-card">
			<p class="text-xs font-medium text-ink-11 uppercase">New concept · {def?.title}</p>
			<p class="mt-3 text-base leading-relaxed text-ink-12">{def?.intro}</p>
			<button
				type="button"
				onclick={() => {
					if (introSubskillId) seenIntros = [...seenIntros, introSubskillId];
					const targetSid = introSubskillId ?? undefined;
					introSubskillId = null;
					pickNextStep(targetSid);
				}}
				class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
			>
				Got it — test me
			</button>
		</div>

	<!-- PHASE 2: ACTIVE MAIEUTIC LOOP -->
	{:else if activeProbe}
		<div class="rounded-lg bg-raised p-5 shadow-card">
			<div class="flex flex-wrap items-baseline justify-between gap-2 text-xs text-ink-11">
				<span class="font-medium uppercase">
					{activeIsReview ? 'Spaced review' : subskillTitle(activeProbe.subskill)}
				</span>
				<span class="font-mono">{activeProbe.angle} · {activeProbe.difficulty}</span>
			</div>

			<p class="mt-3 text-base text-ink-12">{activeProbe.prompt}</p>

			{#if activeProbe.type === 'choice'}
				<div class="mt-4 flex flex-col gap-2">
					{#each displayOrder(activeProbe.options.length, activeProbe.id) as oi (oi)}
{@const opt = activeProbe.options[oi]}
						{@const isRight = (stepOutcome !== null || pendingDevilsAdvocate) && oi === activeProbe.correct}
						{@const isWrong = lastWrongOption === oi && oi !== activeProbe.correct}
						<button
							type="button"
							onclick={() => submitChoice(oi)}
							aria-disabled={stepOutcome !== null || pendingDevilsAdvocate || activeFollowUp !== null}
							class={[
								'flex min-h-9 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors duration-150 ease-out max-md:min-h-11',
								!isRight && !isWrong && 'bg-raised text-ink-12 shadow-button active:scale-[.99]',
								isRight && 'badge-green',
								isWrong && 'badge-red'
							]}
						>
							<span class="flex-1">{opt.text}</span>
							{#if isRight}<Check class="size-4 shrink-0" aria-hidden="true" />{/if}
							{#if isWrong}<X class="size-4 shrink-0" aria-hidden="true" />{/if}
						</button>
					{/each}
				</div>
			{:else}
				<form
					class="mt-4 flex flex-wrap items-center gap-2"
					onsubmit={(e) => {
						e.preventDefault();
						submitNumeric();
					}}
				>
					<input
						type="text"
						inputmode="decimal"
						bind:value={numericInput}
						disabled={stepOutcome !== null || pendingDevilsAdvocate || activeFollowUp !== null}
						placeholder="Your estimate"
						class="h-9 w-40 rounded-md bg-ink-3 px-3 font-mono text-sm tabular-nums text-ink-12 max-md:h-11"
					/>
					{#if activeProbe.unit}<span class="font-mono text-xs text-ink-11">{activeProbe.unit}</span>{/if}
					<button
						type="submit"
						disabled={stepOutcome !== null || pendingDevilsAdvocate || activeFollowUp !== null}
						class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground disabled:opacity-50 max-md:h-11"
					>
						Check
					</button>
				</form>
			{/if}

			<!-- Narrowing counter-question on first miss -->
			{#if activeFollowUp}
				<div class="mt-5 rounded-md bg-ink-3 p-4" aria-live="polite">
					<p class="text-xs font-medium text-red-11 uppercase">Not quite — narrow it down</p>
					<p class="mt-1.5 text-sm text-ink-12">{activeFollowUp.prompt}</p>
					<div class="mt-3 flex flex-col gap-1.5">
						{#each displayOrder(activeFollowUp.options.length, activeFollowUp.prompt) as fi (fi)}
{@const fopt = activeFollowUp.options[fi]}
							{@const fRight = followUpPicked !== null && fi === activeFollowUp.correct}
							{@const fWrong = followUpPicked === fi && fi !== activeFollowUp.correct}
							<button
								type="button"
								onclick={() => answerFollowUp(fi)}
								class={[
									'flex min-h-8 w-full items-center rounded-md px-3 py-1.5 text-left text-sm max-md:min-h-11',
									followUpPicked === null && 'bg-raised text-ink-12 shadow-button',
									followUpPicked !== null && !fRight && !fWrong && 'bg-raised text-ink-11',
									fRight && 'badge-green',
									fWrong && 'badge-red'
								]}
							>
								{fopt}
							</button>
						{/each}
					</div>
					{#if followUpPicked !== null}
						<button
							type="button"
							onclick={returnFromFollowUp}
							class="mt-3 h-8 rounded-md bg-primary px-3 text-xs tracking-ui text-primary-foreground max-md:h-11"
						>
							Try the main question again
						</button>
					{/if}
				</div>
			{/if}

			<!-- Devil's advocate pushback on right answer -->
			{#if pendingDevilsAdvocate && activeProbe.devilsAdvocate}
				{@const da = activeProbe.devilsAdvocate}
				<div class="mt-5 rounded-md bg-ink-3 p-4" aria-live="polite">
					<p class="text-xs font-medium text-ink-12 uppercase">Right. Now defend it</p>
					<p class="mt-1.5 text-sm text-ink-12">{da.prompt}</p>
					<div class="mt-3 flex flex-col gap-1.5">
						{#each displayOrder(da.options.length, da.prompt) as di (di)}
{@const dopt = da.options[di]}
							{@const dRight = daPicked !== null && di === da.correct}
							{@const dWrong = daPicked === di && di !== da.correct}
							<button
								type="button"
								onclick={() => answerDevilsAdvocate(di)}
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
						<p class="mt-2.5 text-sm text-ink-11">{da.explanation}</p>
					{/if}
				</div>
			{/if}

			<!-- Micro-explanation & next button -->
			{#if stepOutcome}
				<div class="mt-5 border-t border-ink-5 pt-4" aria-live="polite">
					<p class="text-sm text-ink-11">
						<span class={stepOutcome === 'correct' ? 'text-green-11' : 'text-ink-12'}>
							{stepOutcome === 'correct' ? 'Right.' : 'Key idea:'}
						</span>
						{activeProbe.microExplanation}
					</p>
					<div class="mt-4 flex flex-wrap items-center gap-2">
						<button
							type="button"
							onclick={() => pickNextStep()}
							class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
						>
							Next question
						</button>
						{#if onOpenReference && activeProbe.referenceAnchor}
							<button
								type="button"
								onclick={() => onOpenReference(activeProbe?.referenceAnchor)}
								class="h-9 rounded-md bg-raised px-3 text-xs tracking-ui text-ink-11 shadow-button hover:text-ink-12 max-md:h-11"
							>
								Read in reference
							</button>
						{/if}
					</div>
				</div>
			{:else if !pendingDevilsAdvocate}
				<div class="mt-4 flex items-center justify-end">
					<button
						type="button"
						onclick={justTellMe}
						class="h-8 rounded-md px-2.5 text-xs text-ink-11 hover:text-ink-12 max-md:h-11"
					>
						Just tell me
					</button>
				</div>
			{/if}
		</div>

	<!-- READY / TRANSITION CARD (after diagnostic or when all subskills hit target) -->
	{:else}
		<div class="rounded-lg bg-raised p-5 shadow-card">
			{#if mastered}
				<p class="text-base font-medium text-green-11">Module mastered.</p>
				<p class="mt-1.5 text-sm text-ink-11">
					You passed the final mixed assessment at {mod?.target ?? 4}/5. You can switch to Target 5/5 in the skill map above for full mastery, or drill any subskill directly.
				</p>
				<div class="mt-4 flex flex-wrap gap-2">
					<button
						type="button"
						onclick={() => startCapstone()}
						class="h-9 rounded-md bg-raised px-3.5 text-sm tracking-ui text-ink-12 shadow-button max-md:h-11"
					>
						Retake final assessment
					</button>
					<button
						type="button"
						onclick={() => pickNextStep(subskillIds[0])}
						class="h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
					>
						Keep drilling
					</button>
				</div>
			{:else if allAtTarget}
				<p class="text-base text-ink-12">All subskills reached {mod?.target ?? 4}/5.</p>
				<p class="mt-1.5 text-sm text-ink-11">
					Run the final mixed assessment (one question per subskill plus an integrative scenario, no hints) to complete this module.
				</p>
				<button
					type="button"
					onclick={startCapstone}
					class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>
					Start final assessment
				</button>
			{:else}
				<p class="text-base text-ink-12">
					{diagJustPlaced ? 'Initial skill map ready.' : 'Ready to continue.'}
				</p>
				<p class="mt-1.5 text-sm text-ink-11">
					Proposed focus: <span class="text-ink-12">{subskillTitle(mod?.currentFocus ?? subskillIds[0])}</span>. Click any row in the skill map above to override.
				</p>
				<button
					type="button"
					onclick={() => pickNextStep()}
					class="mt-4 h-9 rounded-md bg-primary px-3.5 text-sm tracking-ui text-primary-foreground max-md:h-11"
				>
					Start focus: {subskillTitle(mod?.currentFocus ?? subskillIds[0])}
				</button>
			{/if}
		</div>
	{/if}
</section>

<StateTransferDialog bind:open={transferOpen} {slug} {title} {bank} />
