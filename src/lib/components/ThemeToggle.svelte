<script lang="ts">
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';

	let dark = $state(false);
	$effect(() => {
		dark = document.documentElement.classList.contains('dark');
	});

	function toggle() {
		dark = !dark;
		document.documentElement.classList.toggle('dark', dark);
		try {
			localStorage.setItem('theme', dark ? 'dark' : 'light');
		} catch {
			// Storage blocked: the choice lasts for this page view only.
		}
	}
</script>

<button
	type="button"
	onclick={toggle}
	aria-label={dark ? 'Use light theme' : 'Use dark theme'}
	class="grid size-9 place-items-center rounded-lg border border-ink-6 bg-raised text-ink-11 transition-colors duration-150 hover:border-ink-7 hover:text-ink-12 focus-visible:outline-2 focus-visible:outline-ink-10 max-md:size-11"
>
	{#if dark}<Sun class="size-4" aria-hidden="true" />{:else}<Moon class="size-4" aria-hidden="true" />{/if}
</button>
