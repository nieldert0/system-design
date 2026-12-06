<script lang="ts" module>
	export type FlowBox = { id: string; label: string; x: number; y: number; w?: number; h?: number };
	// A dot travels from one box to another. `fail` draws it in the warning colour (e.g. denied);
	// `label` is drawn at the arrow's midpoint (e.g. "5%").
	export type FlowMove = { from: string; to: string; fail?: boolean; label?: string };
	// `visible` omitted = every box is shown. `links` are standing connections drawn without a dot, so
	// earlier steps stay readable. `sequence` plays moves one after another (a request's path) instead of
	// together (a fan-out).
	export type FlowStep = { caption: string; moves: FlowMove[]; visible?: string[]; links?: FlowMove[]; sequence?: boolean };
	// A walkthrough tells its story in cases: A is always the normal flow, then what goes wrong (failure)
	// or another path (variant). The tuple type makes "normal first" a compile error to get wrong.
	export type FlowCase = { name: string; steps: FlowStep[] };
	export type FlowCases = [FlowCase & { kind: 'normal' }, ...(FlowCase & { kind: 'failure' | 'variant' })[]];
	export type FlowCheckpoint = {
		/** Triggered before advancing to this 0-based step index. */
		beforeStep: number;
		prompt: string;
		options: string[];
		correct: number;
		nudge: string;
	};
	const HOP = 750; // ms between sequenced moves: one dot arrives before the next leaves
</script>

<script lang="ts">
	import Walkthrough from './Walkthrough.svelte';

	// Data-driven walkthrough: boxes, arrows, and dots moving between them.
	let {
		title,
		desc,
		viewBox,
		boxes,
		cases,
		checkpoints = []
	}: {
		title: string;
		desc: string;
		viewBox: string;
		boxes: FlowBox[];
		/** The story, normal flow first; each case renders as its own walkthrough. */
		cases: FlowCases;
		checkpoints?: FlowCheckpoint[];
	} = $props();

	const LETTERS = 'ABCDEFGH';

	let predictMode = $state(true);
	let pickedByStep = $state<Record<number, number | null>>({});
	let attemptsByStep = $state<Record<number, number>>({});

	function choosePrediction(stepIndex: number, optionIndex: number, cp: FlowCheckpoint) {
		if (pickedByStep[stepIndex] === cp.correct) return;
		pickedByStep = { ...pickedByStep, [stepIndex]: optionIndex };
		if (optionIndex !== cp.correct) {
			attemptsByStep = { ...attemptsByStep, [stepIndex]: (attemptsByStep[stepIndex] ?? 0) + 1 };
		}
	}

	const byId = $derived(new Map(boxes.map((b) => [b.id, { w: 120, h: 44, ...b }])));
	const box = (id: string) => {
		const b = byId.get(id);
		if (!b) throw new Error(`FlowWalkthrough: unknown box "${id}"`);
		return b;
	};
	const center = (id: string) => {
		const b = box(id);
		return [b.x + b.w / 2, b.y + b.h / 2] as const;
	};
	// Arrow endpoints: the centre-to-centre line, trimmed to each box's edge (plus a gap for the arrowhead).
	const arrow = (from: string, to: string) => {
		const a = box(from), b = box(to);
		const [x1, y1] = center(from), [x2, y2] = center(to);
		const dx = x2 - x1, dy = y2 - y1;
		const tFrom = Math.min(Math.abs(a.w / 2 / (dx || 1e-9)), Math.abs(a.h / 2 / (dy || 1e-9)));
		const tTo = Math.min(Math.abs(b.w / 2 / (dx || 1e-9)), Math.abs(b.h / 2 / (dy || 1e-9))) + 4 / Math.hypot(dx, dy);
		return { x1: x1 + dx * tFrom, y1: y1 + dy * tFrom, x2: x2 - dx * tTo, y2: y2 - dy * tTo, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
	};
	// Arrow labels sit beside the line, never on it: offset along the normal, toward the upper side
	// (or the right, for vertical arrows), and anchored so the text grows away from the stroke.
	const labelAt = (l: ReturnType<typeof arrow>) => {
		const dx = l.x2 - l.x1, dy = l.y2 - l.y1;
		const len = Math.hypot(dx, dy) || 1;
		let nx = -dy / len, ny = dx / len;
		if (ny > 0 || (Math.abs(ny) < 1e-6 && nx < 0)) [nx, ny] = [-nx, -ny];
		const GAP = 8;
		const vertical = Math.abs(nx) > 0.9;
		return {
			x: l.mx + nx * GAP,
			y: l.my + ny * GAP + (vertical ? 4 : 0),
			anchor: vertical ? (nx > 0 ? 'start' : 'end') : 'middle'
		} as const;
	};
	const uid = $props.id();
	const delay = (s: FlowStep, i: number) => i * (s.sequence ? HOP : 90);
	// Sequenced steps stay on screen long enough for every hop to finish.
	const dwellFor = (steps: FlowStep[]) => (i: number) => 2600 + (steps[i].sequence ? (steps[i].moves.length - 1) * HOP : 0);
	const isNew = (steps: FlowStep[], i: number, id: string) =>
		i > 0 && (!steps[i].visible || steps[i].visible!.includes(id)) && !!steps[i - 1].visible && !steps[i - 1].visible!.includes(id);
</script>

<!-- Each case is its own walkthrough with its own Play: the normal flow first, then what goes wrong. -->
{#each cases as c, ci (ci)}
{@const steps = c.steps}
<Walkthrough title="Case {LETTERS[ci]} · {c.name}" heading={cases.length > 1 ? `Case ${LETTERS[ci]} · ${c.name}` : undefined} desc="{title}. {desc}" {viewBox} steps={steps.map((s) => s.caption)} dwell={dwellFor(steps)}>
	{#snippet children(step: number, started: boolean)}
		{@const s = steps[step]}
		<defs>
			<marker id="{uid}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
				<path class="d-arrow" d="M0,0 L10,5 L0,10 z" />
			</marker>
		</defs>
		<!-- A move to the same box just highlights it, so it gets no arrow. Each arrow is trimmed to the box edges along the line between centres. -->
		{#each started ? (s.links ?? []) : [] as m, i (i)}
			{@const l = arrow(m.from, m.to)}
			<line class="d-line d-link" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} marker-end="url(#{uid}-arrow)" />
		{/each}
		{#key step}
			{#each started ? s.moves.filter((m) => m.from !== m.to) : [] as m, i (i)}
				{@const l = arrow(m.from, m.to)}
				<g class="flow-arrow" style="animation-delay: {delay(s, i)}ms">
					<line class="d-line" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} marker-end="url(#{uid}-arrow)" />
					{#if m.label}
						{@const p = labelAt(l)}
						<text class="d-meta d-label" x={p.x} y={p.y} text-anchor={p.anchor}>{m.label}</text>
					{/if}
				</g>
			{/each}
		{/key}
		{#each boxes as bx (bx.id)}
			{@const b = box(bx.id)}
			{@const shown = !s.visible || s.visible.includes(b.id)}
			<g style="opacity: {shown ? 1 : 0}" aria-hidden={!shown || undefined}>
				<rect class="d-box" class:d-new={isNew(steps, step, b.id)} x={b.x} y={b.y} width={b.w} height={b.h} rx="6" />
				<text class="d-text" x={b.x + b.w / 2} y={b.y + b.h / 2 + 4} text-anchor="middle">{b.label}</text>
			</g>
		{/each}
		<!-- Fresh dots each step. A dot rides its own arrow, from the source edge to the arrowhead;
		     a move to the same box pulses on that box's top edge instead. -->
		{#key step}
			{#each started ? s.moves : [] as m, i (i)}
				{#if m.from === m.to}
					{@const [cx] = center(m.to)}
					<g class="flow-dot flow-dot-here" style="transform: translate({cx}px, {box(m.to).y}px); animation-delay: {delay(s, i)}ms">
						<circle r="7" class={m.fail ? 'd-wait' : 'd-token'} />
					</g>
				{:else}
					{@const l = arrow(m.from, m.to)}
					<g class="flow-dot" style="--fx: {l.x1}px; --fy: {l.y1}px; transform: translate({l.x2}px, {l.y2}px); animation-delay: {delay(s, i)}ms">
						<circle r="7" class={m.fail ? 'd-wait' : 'd-token'} />
					</g>
				{/if}
			{/each}
		{/key}
	{/snippet}
</Walkthrough>
{/each}

{#if checkpoints.length}
	<div class="not-prose -mt-4 mb-8 rounded-lg bg-raised p-4 shadow-card">
		<div class="flex items-center justify-between gap-2">
			<span class="text-xs font-medium text-ink-11 uppercase">Predict before animating</span>
			<button
				type="button"
				onclick={() => (predictMode = !predictMode)}
				class="h-7 rounded-md bg-raised shadow-button px-2.5 text-xs tracking-ui text-ink-12 transition-colors duration-150"
			>
				{predictMode ? 'Hide prediction' : 'Test your prediction'}
			</button>
		</div>
		{#if predictMode}
			<div class="mt-3 flex flex-col gap-4">
				{#each checkpoints as cp (cp.beforeStep)}
					{@const picked = pickedByStep[cp.beforeStep] ?? null}
					{@const solved = picked === cp.correct}
					{@const tries = attemptsByStep[cp.beforeStep] ?? 0}
					<div>
						<p class="text-sm text-ink-12">{cp.prompt}</p>
						<div class="mt-2 flex flex-col gap-1.5">
							{#each cp.options as opt, oi (oi)}
								{@const isRight = (solved || tries >= 2) && oi === cp.correct}
								{@const isWrong = picked === oi && oi !== cp.correct}
								<button
									type="button"
									onclick={() => choosePrediction(cp.beforeStep, oi, cp)}
									class={[
										'flex min-h-8 w-full items-center rounded-md px-3 py-1.5 text-left text-sm transition-colors duration-150 ease-out max-md:min-h-11',
										!isRight && !isWrong && 'bg-raised text-ink-12 shadow-button active:scale-[.99]',
										isRight && 'badge-green',
										isWrong && 'badge-red'
									]}
								>
									{opt}
								</button>
							{/each}
						</div>
						{#if picked !== null && !solved}
							<p class="mt-2 text-xs text-ink-11" aria-live="polite">
								<span class="text-red-11">Not quite —</span> {cp.nudge}
							</p>
						{:else if solved}
							<p class="mt-2 text-xs text-green-11" aria-live="polite">Right — step through the diagram above to verify.</p>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}
