<script lang="ts">
	import { ANSWER_MAX, CLUES_PER_CATEGORY, QUESTION_MAX } from '../bank/limits.ts';
	import type { BankCategory } from '../bank/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import CharCount from './CharCount.svelte';
	import './editor.css';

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

<Dialog
	bind:this={dialog}
	title={t.editor.clueTitle(category.name.trim() || t.page.unnamedCategory, values[row] ?? 0)}
	{onclose}
>
	<p class="where">{t.editor.rowOf(row + 1, CLUES_PER_CATEGORY)}</p>

	<div class="field">
		<label for="{id}-q">{t.editor.question}</label>
		<textarea
			class="ed-input"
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
		{#key row}<CharCount id="{id}-qc" value={clue.question} max={QUESTION_MAX} />{/key}
	</div>

	<div class="field">
		<label for="{id}-a">{t.editor.answer}</label>
		<input
			class="ed-input"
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
		{#key row}<CharCount id="{id}-ac" value={clue.answer} max={ANSWER_MAX} />{/key}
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

	.nav {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}

	.nav :global(.done) {
		margin-inline-start: auto;
	}
</style>
