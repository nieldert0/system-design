<script lang="ts">
	import type { Snippet } from 'svelte';

	// Inline SVG figure with an accessible title and description. Draw with the
	// diagram classes (.d-box, .d-line, .d-text, ...) so both themes stay readable.
	let {
		title,
		desc,
		viewBox,
		caption,
		fit = false,
		children
	}: { title: string; desc: string; viewBox: string; caption?: string; children: Snippet; fit?: boolean } = $props();
	const uid = $props.id();
</script>

<figure class="not-prose my-8">
	<div class="diagram-card overflow-x-auto rounded-lg bg-raised p-4 shadow-card">
		<!-- Static figures never shrink below 80% of drawn size (labels stay ≥9.6px) and scroll instead;
		     animated ones `fit`, so moving dots never leave view, and enlarge their labels on phones. -->
		<!-- The name lives in aria-label, not <title>: a <title> pops a native hover tooltip that repeats
		     the visible heading and gets clipped at the viewport edge. -->
		<svg {viewBox} role="img" aria-label={title} aria-describedby="{uid}-d" class="diagram block h-auto w-full" style:min-width={fit ? undefined : `${Number(viewBox.split(' ')[2]) * 0.8}px`}>
			<desc id="{uid}-d">{desc}</desc>
			{@render children()}
		</svg>
	</div>
	{#if caption}<figcaption class="mt-2 text-sm text-ink-11">{caption}</figcaption>{/if}
</figure>
