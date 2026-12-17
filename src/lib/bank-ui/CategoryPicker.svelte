<script lang="ts">
	import { isPlayableCategory, readyClues, searchCategories } from '../bank/ops.ts';
	import { lastPlayedText } from '../bank/relative.ts';
	import type { BankCategory } from '../bank/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import './editor.css';

	interface Props {
		categories: BankCategory[];
		/** Ids already placed on the board: shown but not pickable. */
		taken: Set<string>;
		onpick: (id: string) => void;
	}
	let { categories, taken, onpick }: Props = $props();

	const id = uid('pick');
	let dialog = $state<Dialog>();
	let query = $state('');
	let now = $state(0);
	let search = $state<HTMLInputElement>();

	const hits = $derived(searchCategories(categories, query));

	export function show() {
		query = '';
		now = Date.now();
		dialog?.show();
		search?.focus();
	}

	function pick(cid: string) {
		dialog?.close();
		onpick(cid);
	}
</script>

<Dialog bind:this={dialog} title={t.board.pickTitle}>
	<div class="ed-field">
		<label for="{id}-q">{t.board.pickSearch}</label>
		<input
			id="{id}-q"
			bind:this={search}
			class="ed-input"
			type="search"
			autocomplete="off"
			bind:value={query}
		/>
	</div>
	<p class="count" role="status">{t.page.resultCount(hits.length)}</p>
	{#if hits.length}
		<ul class="list">
			{#each hits as c (c.id)}
				{@const on = taken.has(c.id)}
				{@const ready = isPlayableCategory(c)}
				<li>
					<button type="button" class="item" disabled={on} onclick={() => pick(c.id)}>
						<span class="name">{c.name.trim() || t.page.unnamedCategory}</span>
						<span class="meta">
							{#if ready}{t.page.ready}{:else}{t.board.pickNotReady}, {t.page.clueProgress(
									readyClues(c)
								)}{/if}
							· {t.page.lastPlayed(lastPlayedText(c.lastPlayedAt, now))}
						</span>
						{#if on}<span class="why">{t.board.pickOnBoard}</span>{/if}
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="empty">{t.board.pickEmpty}</p>
	{/if}
	<div class="row">
		<Button variant="secondary" onclick={() => dialog?.close()}>{t.board.pickClose}</Button>
	</div>
</Dialog>

<style>
	.count {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.empty {
		margin: 0;
		color: var(--color-dust);
	}

	.list {
		display: grid;
		gap: var(--space-2);
		max-block-size: 45dvh;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	.item {
		display: grid;
		gap: 0.15em;
		inline-size: 100%;
		min-block-size: var(--target-min);
		padding: var(--space-2) var(--space-3);
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}

	.item:hover:not(:disabled) {
		border-color: var(--color-tungsten);
	}

	.item:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.item:disabled {
		cursor: not-allowed;
		opacity: 0.7;
		border-style: dashed;
	}

	.name {
		font-weight: 700;
	}

	.meta {
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.why {
		color: var(--color-wait);
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.row {
		display: flex;
	}
</style>
