<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { buildAiHandoffPrompt } from '#lib/mastery.js';
	import { mastery } from '#lib/mastery-state.svelte.js';
	import type { TutorBank } from '#lib/tutor.js';

	let {
		open = $bindable(false),
		slug,
		title,
		bank
	}: {
		open?: boolean;
		slug?: string;
		title?: string;
		bank?: TutorBank;
	} = $props();

	let pasted = $state('');
	let status = $state<{ ok: boolean; msg: string } | null>(null);
	let copied = $state<'state' | 'ai' | null>(null);

	const stateBlock = $derived(mastery.serializeState(slug));

	async function copyText(text: string, kind: 'state' | 'ai') {
		try {
			await navigator.clipboard.writeText(text);
			copied = kind;
			setTimeout(() => {
				if (copied === kind) copied = null;
			}, 1800);
		} catch {
			status = { ok: false, msg: 'Clipboard unavailable — select and copy manually.' };
		}
	}

	function copyAiHandoff() {
		if (!bank || !title || !slug) return;
		const prompt = buildAiHandoffPrompt(title, bank, mastery.getModule(slug), stateBlock);
		copyText(prompt, 'ai');
	}

	function handleImport() {
		if (!pasted.trim()) return;
		try {
			const count = mastery.importState(pasted);
			status = { ok: true, msg: `Restored progress for ${count} lesson${count === 1 ? '' : 's'}.` };
			pasted = '';
		} catch (e) {
			status = { ok: false, msg: e instanceof Error ? e.message : 'Could not parse state block.' };
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-w-lg rounded-xl bg-raised p-5 shadow-popover">
		<Dialog.Header>
			<Dialog.Title class="text-xl text-ink-12">Save or resume state</Dialog.Title>
			<Dialog.Description class="mt-1 text-sm text-ink-11">
				Move your skill map across browsers, or paste it into an LLM running the socratic-tutor skill and import the updated block back.
			</Dialog.Description>
		</Dialog.Header>

		<div class="mt-4 flex flex-col gap-4">
			<div>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-medium text-ink-11 uppercase">Save state</span>
					<div class="flex gap-2">
						<button
							type="button"
							onclick={() => copyText(stateBlock, 'state')}
							class="h-8 rounded-md bg-raised px-3 text-xs tracking-ui text-ink-12 shadow-button transition-transform duration-150 ease-out active:scale-95"
						>
							{copied === 'state' ? 'Copied' : 'Copy state'}
						</button>
						{#if bank && title && slug}
							<button
								type="button"
								onclick={copyAiHandoff}
								class="h-8 rounded-md bg-primary px-3 text-xs tracking-ui text-primary-foreground transition-transform duration-150 ease-out active:scale-95"
							>
								{copied === 'ai' ? 'Copied prompt' : 'Copy AI tutor prompt'}
							</button>
						{/if}
					</div>
				</div>
				<pre class="mt-2 max-h-40 overflow-auto rounded-lg bg-ink-3 p-3 font-mono text-xs text-ink-12">{stateBlock}</pre>
			</div>

			<div>
				<label for="resume-state-input" class="text-xs font-medium text-ink-11 uppercase">Resume from</label>
				<textarea
					id="resume-state-input"
					bind:value={pasted}
					rows="4"
					placeholder="Paste a `resume from:` block here..."
					class="mt-2 w-full rounded-lg bg-ink-3 p-3 font-mono text-xs text-ink-12 placeholder:text-ink-10"
				></textarea>
				<div class="mt-2 flex items-center justify-between gap-3">
					<button
						type="button"
						onclick={handleImport}
						disabled={!pasted.trim()}
						class="h-8 rounded-md bg-primary px-3 text-xs tracking-ui text-primary-foreground transition-transform duration-150 ease-out active:scale-95 disabled:opacity-50"
					>
						Restore state
					</button>
					{#if status}
						<p class={['text-xs', status.ok ? 'text-green-11' : 'text-red-11']} aria-live="polite">{status.msg}</p>
					{/if}
				</div>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
