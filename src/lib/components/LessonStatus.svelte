<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import type { LessonStatus } from '#lib/lesson-status.svelte.js';

	let { status }: { status: LessonStatus } = $props();
</script>

{#if status.kind === 'due'}<span class="font-mono text-2xs text-red-11">due</span
>{:else if status.kind === 'done'}<Check class="size-3.5 shrink-0 text-green-11" aria-label={status.mastered ? 'Mastered' : 'Passed'} />{:else if status.kind === 'read'}<Check class="size-3.5 shrink-0 text-ink-10" aria-label="Read" />{:else if status.kind === 'level'}<span
		class="font-mono text-2xs tabular-nums text-ink-11">{status.percent}%</span
	>{:else if status.kind === 'tutor'}<span class="font-mono text-2xs text-ink-10">tutor</span>{/if}
