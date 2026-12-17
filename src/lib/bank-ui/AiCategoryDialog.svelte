<script lang="ts">
	import { onDestroy } from 'svelte';
	import { AI_CALL_TIMEOUT_MS, AI_TONE_MAX, NAME_MAX } from '../bank/limits.ts';
	import type { BankCategory, BankClue } from '../bank/types.ts';
	import type { Session } from '../client/session.svelte.ts';
	import type { ErrorCode } from '../game/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank, errorText } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import { applyClues, initialPicks, type Suggestion } from './aiApply.ts';
	import './editor.css';

	type Difficulty = 'easy' | 'mixed' | 'hard';

	interface Props {
		/** The live category: read again when "Lägg in valda" is pressed. */
		category: BankCategory;
		values: number[];
		session: Pick<Session, 'call'>;
		onapply: (c: BankCategory) => void;
		onclose?: () => void;
	}
	let { category, values, session, onapply, onclose }: Props = $props();
	const t = bank.ai;

	const id = uid('ai');
	let dialog = $state<Dialog>();

	let name = $state('');
	let tone = $state('');
	let difficulty = $state<Difficulty>('mixed');
	let picks = $state<Suggestion[] | null>(null);
	// 'all' while the first suggestion is fetched, a row index while one row is redone.
	let busy = $state<'all' | number | null>(null);
	let problem = $state('');
	// Announced in the status region when a reply is accepted.
	let ready = $state('');

	// A reply that carries an older token arrived after close or leave: ignore it.
	let token = 0;

	export function show() {
		name = category.name;
		tone = '';
		difficulty = 'mixed';
		picks = null;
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

	function fail(e: unknown) {
		problem = errorText(e as ErrorCode);
	}

	async function suggest(e: SubmitEvent) {
		e.preventDefault();
		if (busy !== null || !name.trim()) return;
		const mine = token;
		busy = 'all';
		problem = '';
		ready = '';
		try {
			const res = await session.call<{ clues: BankClue[] }>(
				'ai:category',
				{ name: name.trim(), tone: tone.trim(), difficulty },
				{ timeoutMs: AI_CALL_TIMEOUT_MS }
			);
			if (mine !== token) return;
			picks = initialPicks(category, res.clues);
			ready = t.ready;
		} catch (err) {
			if (mine !== token) return;
			fail(err);
		} finally {
			if (mine === token) busy = null;
		}
	}

	async function again(row: number) {
		if (busy !== null || !picks) return;
		const mine = token;
		busy = row;
		problem = '';
		ready = '';
		try {
			const res = await session.call<{ clue: BankClue }>(
				'ai:clue',
				{
					name: name.trim(),
					tone: tone.trim(),
					difficulty,
					clues: picks.map((p) => p.clue),
					row
				},
				{ timeoutMs: AI_CALL_TIMEOUT_MS }
			);
			if (mine !== token || !picks) return;
			picks[row] = { ...picks[row], clue: res.clue };
			ready = t.rowReady(values[row] ?? 0);
		} catch (err) {
			if (mine !== token) return;
			fail(err);
		} finally {
			if (mine === token) busy = null;
		}
	}

	function apply() {
		if (!picks || busy !== null || !anyPicked) return;
		onapply(applyClues(category, name, picks));
		dialog?.close();
	}

	const replaces = (row: number) => {
		const c = category.clues[row];
		return !!c && (c.question.trim() !== '' || c.answer.trim() !== '');
	};
	const anyPicked = $derived(picks?.some((p) => p.use) ?? false);
</script>

<Dialog bind:this={dialog} title={t.title} onclose={closed}>
	<form class="form" onsubmit={suggest}>
		<div class="ed-field">
			<label for="{id}-name">{t.category}</label>
			<input
				class="ed-input"
				id="{id}-name"
				type="text"
				autocomplete="off"
				required
				maxlength={NAME_MAX}
				bind:value={name}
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
		<fieldset class="levels">
			<legend>{t.difficulty}</legend>
			{#each [['easy', t.easy], ['mixed', t.mixed], ['hard', t.hard]] as const as [v, label] (v)}
				<label class="level">
					<input type="radio" name="{id}-diff" value={v} bind:group={difficulty} />
					{label}
				</label>
			{/each}
		</fieldset>
		<div>
			<Button type="submit" aria-disabled={busy !== null}>{t.go}</Button>
		</div>
	</form>

	<p class="busy" role="status">{busy === 'all' ? t.thinking : ready}</p>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

	{#if picks}
		<ol class="rows">
			{#each picks as pick, i (i)}
				<li class="row">
					<p class="value">{values[i]} {t.points}</p>
					<p><strong>{t.question}:</strong> {pick.clue.question}</p>
					<p><strong>{t.answer}:</strong> {pick.clue.answer}</p>
					{#if replaces(i)}<p class="note">{t.replaces}</p>{/if}
					<div class="row-actions">
						<label class="use">
							<input
								type="checkbox"
								bind:checked={pick.use}
								aria-label={t.useValue(values[i] ?? 0)}
							/>
							{t.use}
						</label>
						<Button variant="secondary" aria-disabled={busy !== null} onclick={() => again(i)}>
							{busy === i ? t.againBusy : t.again}
							<span class="sr-only">{values[i]} {t.points}</span>
						</Button>
					</div>
				</li>
			{/each}
		</ol>
		<div class="footer">
			<Button aria-disabled={busy !== null || !anyPicked} onclick={apply}>{t.apply}</Button>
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

	.levels {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		font-weight: 650;
	}

	.level,
	.use {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: var(--target-min);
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

	.rows {
		display: grid;
		gap: var(--space-3);
		max-block-size: 45dvh;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	.row {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		border: 1px solid rgb(255 233 207 / 0.3);
		border-radius: var(--radius-m);
	}

	.row p {
		margin: 0;
	}

	.value {
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.note {
		color: var(--color-wait);
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.row-actions,
	.footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}
</style>
