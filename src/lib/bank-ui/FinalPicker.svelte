<script lang="ts">
	import { isPlayableFinal, searchFinals } from '../bank/ops.ts';
	import { lastPlayedText } from '../bank/relative.ts';
	import type { BankFinal } from '../bank/types.ts';
	import Dialog from '../host/Dialog.svelte';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import './editor.css';

	interface Props {
		finals: BankFinal[];
		onpick: (id: string) => void;
	}
	let { finals, onpick }: Props = $props();

	const id = uid('fpick');
	let dialog = $state<Dialog>();
	let query = $state('');
	let now = $state(0);
	let search = $state<HTMLInputElement>();

	const hits = $derived(searchFinals(finals, query));

	export function show() {
		query = '';
		now = Date.now();
		dialog?.show();
		search?.focus();
	}

	function pick(fid: string) {
		dialog?.close();
		onpick(fid);
	}
</script>

<Dialog bind:this={dialog} title={t.board.pickFinalTitle}>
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
			{#each hits as f (f.id)}
				<li>
					<button type="button" class="item" onclick={() => pick(f.id)}>
						<span class="name">{f.category.trim() || t.page.unnamedFinal}</span>
						<span class="meta">
							{f.question.trim() || t.page.noQuestion}
						</span>
						<span class="meta">
							{#if isPlayableFinal(f)}{t.page.ready}{:else}{t.board.pickFinalNotReady}{/if}
							· {t.page.lastPlayed(lastPlayedText(f.lastPlayedAt, now))}
						</span>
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

	.item:hover {
		border-color: var(--color-tungsten);
	}

	.item:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.name {
		font-weight: 700;
	}

	.meta {
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.row {
		display: flex;
	}
</style>
