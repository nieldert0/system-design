<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import type { TopicStatus } from '#lib/lesson-status.svelte.js';

	let { status }: { status: TopicStatus } = $props();
</script>

{#if status.kind === 'due'}<span class="font-mono text-2xs tabular-nums text-red-11">{status.count} due</span
>{:else if status.kind === 'done'}<Check class="size-3.5 shrink-0 text-green-11" aria-label="Mastered" />{:else if status.kind === 'progress'}<span
		class="font-mono text-2xs tabular-nums text-ink-11">{status.pct}%</span
	>{/if}
