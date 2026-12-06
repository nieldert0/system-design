<script lang="ts">
	import { overallPercent, renderBar, type ModuleProgress, type TargetLevel } from '#lib/mastery.js';
	import type { SubskillDef } from '#lib/tutor.js';

	let {
		title,
		subskills,
		progress,
		interactive = false,
		onselect,
		ontarget
	}: {
		title: string;
		subskills: SubskillDef[];
		progress: ModuleProgress | undefined;
		interactive?: boolean;
		onselect?: (subskillId: string) => void;
		ontarget?: (target: TargetLevel) => void;
	} = $props();

	const pct = $derived(overallPercent(subskills, progress));
	const target = $derived<TargetLevel>(progress?.target ?? 4);
</script>

<section class="rounded-lg bg-raised p-4 shadow-card" aria-label="Skill map for {title}">
	<div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-5 pb-3 font-mono text-xs tabular-nums">
		<span class="text-ink-12">Topic: {title}</span>
		<span class="text-ink-11">
			overall: <span class="text-ink-12">{renderBar(pct, 100, 10)}</span> {pct}%
		</span>
	</div>

	<ul class="mt-3 flex flex-col gap-1 font-mono text-xs tabular-nums">
		{#each subskills as s (s.id)}
			{@const sp = progress?.subskills[s.id]}
			{@const lv = sp?.level ?? 0}
			{@const focused = progress?.currentFocus === s.id}
			{@const met = lv >= target}
			<li>
				{#if interactive && onselect}
					<button
						type="button"
						onclick={() => onselect(s.id)}
						class={[
							'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-ink-3',
							focused && 'bg-ink-3'
						]}
					>
						<span class="min-w-0 flex-1 truncate text-ink-12">{s.title}</span>
						<span class="shrink-0 text-ink-11" aria-hidden="true">[{renderBar(lv, 5, 10)}]</span>
						<span class="w-8 shrink-0 text-right text-ink-12">{lv}/5</span>
						<span class="w-28 shrink-0 text-right max-sm:hidden">
							{#if focused}
								<span class="text-ink-12">&lt;- focus</span>
							{:else if met}
								<span class="text-green-11">* {lv >= 5 ? 'mastery' : 'independent'}</span>
							{:else if sp?.misconceptions.length}
								<span class="text-red-11">revisit</span>
							{/if}
						</span>
					</button>
				{:else}
					<div class="flex items-center gap-3 px-2 py-1">
						<span class="min-w-0 flex-1 truncate text-ink-12">{s.title}</span>
						<span class="shrink-0 text-ink-11" aria-hidden="true">[{renderBar(lv, 5, 10)}]</span>
						<span class="w-8 shrink-0 text-right text-ink-12">{lv}/5</span>
						<span class="w-28 shrink-0 text-right max-sm:hidden">
							{#if focused}
								<span class="text-ink-12">&lt;- focus</span>
							{:else if met}
								<span class="text-green-11">* {lv >= 5 ? 'mastery' : 'independent'}</span>
							{/if}
						</span>
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink-5 pt-3 text-xs text-ink-11">
		<span>0 unaware · 1 heard · 2 follow · 3 with help · 4 independent · 5 teach</span>
		{#if interactive && ontarget}
			<div class="inline-flex rounded-md bg-ink-3 p-0.5">
				<button
					type="button"
					onclick={() => ontarget(4)}
					class={[
						'h-7 rounded-sm px-2 text-xs tracking-ui transition-colors duration-150',
						target === 4 ? 'bg-raised text-ink-12 shadow-button' : 'text-ink-11 hover:text-ink-12'
					]}
				>
					Target 4/5
				</button>
				<button
					type="button"
					onclick={() => ontarget(5)}
					class={[
						'h-7 rounded-sm px-2 text-xs tracking-ui transition-colors duration-150',
						target === 5 ? 'bg-raised text-ink-12 shadow-button' : 'text-ink-11 hover:text-ink-12'
					]}
				>
					Full 5/5
				</button>
			</div>
		{/if}
	</div>
</section>
