<script lang="ts">
	import { isPlayableCategory, readyClues, searchCategories } from '../bank/ops.ts';
	import { lastPlayedText } from '../bank/relative.ts';
	import type { BankCategory } from '../bank/types.ts';
	import { bank as t } from '../strings.ts';
	import PickerDialog from './PickerDialog.svelte';

	interface Props {
		categories: BankCategory[];
		/** Ids already placed on the board: shown but not pickable. */
		taken: Set<string>;
		onpick: (id: string) => void;
	}
	let { categories, taken, onpick }: Props = $props();

	let dialog = $state<PickerDialog>();
	let query = $state('');
	let now = $state(0);

	const hits = $derived(searchCategories(categories, query));

	export function show() {
		query = '';
		now = Date.now();
		dialog?.show();
	}

	function pick(cid: string) {
		dialog?.close();
		onpick(cid);
	}
</script>

<PickerDialog bind:this={dialog} title={t.board.pickTitle} bind:query count={hits.length}>
	{#each hits as c (c.id)}
		{@const on = taken.has(c.id)}
		<li>
			<!-- aria-disabled, not disabled: a taken category stays focusable, so keyboard and
			     screen reader users can reach it, hear why, and scroll the list past it. -->
			<button
				type="button"
				class="pk-item"
				aria-disabled={on ? 'true' : undefined}
				onclick={() => !on && pick(c.id)}
			>
				<span class="pk-name">{c.name.trim() || t.page.unnamedCategory}</span>
				<span class="pk-meta">
					{#if isPlayableCategory(c)}{t.page.ready}{:else}{t.board.pickNotReady}, {t.page.clueProgress(
							readyClues(c)
						)}{/if}
					· {t.page.lastPlayed(lastPlayedText(c.lastPlayedAt, now))}
				</span>
				{#if on}<span class="pk-why">{t.board.pickOnBoard}</span>{/if}
			</button>
		</li>
	{/each}
</PickerDialog>
