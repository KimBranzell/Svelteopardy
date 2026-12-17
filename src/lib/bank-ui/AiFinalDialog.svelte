<script lang="ts">
	import { onDestroy } from 'svelte';
	import { AI_CALL_TIMEOUT_MS, AI_TONE_MAX, AI_TOPIC_MAX } from '../bank/limits.ts';
	import type { BankFinal } from '../bank/types.ts';
	import type { Session } from '../client/session.svelte.ts';
	import type { ErrorCode } from '../game/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank, errorText } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import { applyFinal, finalHasText, type FinalSuggestion } from './aiApply.ts';
	import './editor.css';

	interface Props {
		/** The live final: read again when "Använd" is pressed. */
		final: BankFinal;
		session: Pick<Session, 'call'>;
		onapply: (f: BankFinal) => void;
		onclose?: () => void;
	}
	let { final, session, onapply, onclose }: Props = $props();
	const t = bank.ai;

	const id = uid('aif');
	let dialog = $state<Dialog>();

	let topic = $state('');
	let tone = $state('');
	let suggestion = $state<FinalSuggestion | null>(null);
	// 'first' while the first suggestion is fetched, 'again' while it is redone.
	let busy = $state<'first' | 'again' | null>(null);
	let problem = $state('');
	// Announced in the status region when a reply is accepted.
	let ready = $state('');

	// A reply that carries an older token arrived after close or leave: ignore it.
	let token = 0;

	export function show() {
		topic = final.category;
		tone = '';
		suggestion = null;
		busy = null;
		problem = '';
		ready = '';
		dialog?.show();
	}

	function closed() {
		token += 1;
		busy = null;
		onclose?.();
	}
	onDestroy(() => {
		token += 1;
	});

	async function fetchFinal(kind: 'first' | 'again') {
		if (busy !== null) return;
		const mine = token;
		busy = kind;
		problem = '';
		ready = '';
		try {
			const res = await session.call<{ final: FinalSuggestion }>(
				'ai:final',
				{ topic: topic.trim(), tone: tone.trim() },
				{ timeoutMs: AI_CALL_TIMEOUT_MS }
			);
			if (mine !== token) return;
			const { category, question, answer } = res.final;
			suggestion = { category, question, answer };
			ready = t.finalReady;
		} catch (err) {
			if (mine !== token) return;
			problem = errorText(err as ErrorCode);
		} finally {
			if (mine === token) busy = null;
		}
	}

	function suggest(e: SubmitEvent) {
		e.preventDefault();
		void fetchFinal('first');
	}

	function apply() {
		if (!suggestion || busy !== null) return;
		onapply(applyFinal(final, suggestion));
		dialog?.close();
	}

	const replaces = $derived(finalHasText(final));
</script>

<Dialog bind:this={dialog} title={t.title} onclose={closed}>
	<form class="form" onsubmit={suggest}>
		<div class="ed-field">
			<label for="{id}-topic">{t.topic}</label>
			<input
				class="ed-input"
				id="{id}-topic"
				type="text"
				autocomplete="off"
				maxlength={AI_TOPIC_MAX}
				bind:value={topic}
			/>
		</div>
		<div class="ed-field">
			<label for="{id}-tone">{t.tone}</label>
			<input
				class="ed-input"
				id="{id}-tone"
				type="text"
				autocomplete="off"
				maxlength={AI_TONE_MAX}
				placeholder={t.tonePlaceholder}
				bind:value={tone}
			/>
		</div>
		<div>
			<Button type="submit" aria-disabled={busy !== null}>{t.go}</Button>
		</div>
	</form>

	<p class="busy" role="status">{busy !== null ? t.thinking : ready}</p>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

	{#if suggestion}
		<div class="result">
			<p><strong>{t.category}:</strong> {suggestion.category}</p>
			<p><strong>{t.question}:</strong> {suggestion.question}</p>
			<p><strong>{t.answer}:</strong> {suggestion.answer}</p>
		</div>
		<div class="footer">
			<Button variant="secondary" aria-disabled={busy !== null} onclick={() => fetchFinal('again')}>
				{busy === 'again' ? t.againBusy : t.again}
			</Button>
			<Button aria-disabled={busy !== null} onclick={apply}>
				{replaces ? t.replaceFinal : t.use}
			</Button>
			<Button variant="ghost" onclick={() => dialog?.close()}>{t.cancel}</Button>
		</div>
	{:else}
		<div class="footer">
			<Button variant="ghost" onclick={() => dialog?.close()}>{t.cancel}</Button>
		</div>
	{/if}
</Dialog>

<style>
	.form {
		display: grid;
		gap: var(--space-3);
	}

	.busy {
		margin: 0;
		min-block-size: 1.5em;
		color: var(--color-dust);
	}

	.problem {
		margin: 0;
		color: var(--color-bad);
		font-weight: 650;
	}

	.result {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		border: 1px solid rgb(255 233 207 / 0.3);
		border-radius: var(--radius-m);
	}

	.result p {
		margin: 0;
	}

	.footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}
</style>
