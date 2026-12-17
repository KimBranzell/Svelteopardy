<script lang="ts">
	import { ANSWER_MAX, CLUES_PER_CATEGORY, QUESTION_MAX } from '../bank/limits.ts';
	import type { BankCategory } from '../bank/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import CharCount from './CharCount.svelte';

	interface Props {
		category: BankCategory;
		row: number;
		values: number[];
		onedit: (c: BankCategory) => void;
		onrow: (row: number) => void;
		onclose: () => void;
		onfocusfield?: (field: string | null) => void;
	}
	let { category, row, values, onedit, onrow, onclose, onfocusfield }: Props = $props();

	const id = uid('clue');
	let dialog = $state<Dialog>();
	let questionEl = $state<HTMLTextAreaElement>();

	const clue = $derived(category.clues[row] ?? { question: '', answer: '' });

	export function show() {
		dialog?.show();
	}

	function change(changes: Partial<{ question: string; answer: string }>) {
		const clues = category.clues.map((c, i) => (i === row ? { ...c, ...changes } : c));
		onedit({ ...category, clues });
	}

	function go(next: number) {
		onrow(next);
		// Same dialog stays open; put the cursor where the writing starts.
		queueMicrotask(() => questionEl?.focus());
	}
</script>

<Dialog bind:this={dialog} title={t.editor.clueTitle(values[row] ?? 0)} {onclose}>
	<p class="where">{t.editor.rowOf(row + 1, CLUES_PER_CATEGORY)}</p>

	<div class="field">
		<label for="{id}-q">{t.editor.question}</label>
		<textarea
			id="{id}-q"
			bind:this={questionEl}
			rows="4"
			maxlength={QUESTION_MAX}
			aria-describedby="{id}-qc"
			value={clue.question}
			oninput={(e) => change({ question: e.currentTarget.value })}
			onfocus={() => onfocusfield?.(`clues.${row}.question`)}
			onblur={() => onfocusfield?.(null)}
		></textarea>
		<CharCount id="{id}-qc" value={clue.question} max={QUESTION_MAX} />
	</div>

	<div class="field">
		<label for="{id}-a">{t.editor.answer}</label>
		<input
			id="{id}-a"
			type="text"
			autocomplete="off"
			maxlength={ANSWER_MAX}
			aria-describedby="{id}-ac"
			value={clue.answer}
			oninput={(e) => change({ answer: e.currentTarget.value })}
			onfocus={() => onfocusfield?.(`clues.${row}.answer`)}
			onblur={() => onfocusfield?.(null)}
		/>
		<CharCount id="{id}-ac" value={clue.answer} max={ANSWER_MAX} />
	</div>

	<div class="nav">
		<Button variant="secondary" disabled={row === 0} onclick={() => go(row - 1)}
			>← {t.editor.previous}</Button
		>
		<Button variant="secondary" disabled={row >= CLUES_PER_CATEGORY - 1} onclick={() => go(row + 1)}
			>{t.editor.next} →</Button
		>
		<Button class="done" onclick={() => dialog?.close()}>{t.editor.close}</Button>
	</div>
</Dialog>

<style>
	.where {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.field {
		display: grid;
		gap: var(--space-1);
	}

	label {
		font-weight: 650;
	}

	textarea,
	input {
		inline-size: 100%;
		min-block-size: var(--target-min);
		padding: 0.5em 0.9em;
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
	}

	textarea {
		resize: vertical;
	}

	textarea:focus-visible,
	input:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.nav {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}

	.nav :global(.done) {
		margin-inline-start: auto;
	}
</style>
