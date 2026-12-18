<script lang="ts">
	import type { Bank, BankCategory } from '../bank/types.ts';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import CategoryColumn from './CategoryColumn.svelte';

	interface Props {
		bank: Bank;
		round: 1 | 2;
		slots: (string | null)[];
		values: number[];
		onedit: (c: BankCategory) => void;
		onopenclue: (slot: number, row: number) => void;
		onpick: (slot: number) => void;
		oncreate: (slot: number) => void;
		onremove: (slot: number) => void;
		onfocusfield?: (categoryId: string, field: string | null) => void;
	}
	let {
		bank,
		round,
		slots,
		values,
		onedit,
		onopenclue,
		onpick,
		oncreate,
		onremove,
		onfocusfield
	}: Props = $props();
</script>

<ul class="grid" style:--cols={slots.length}>
	{#each slots as id, slot (slot)}
		{@const category = id ? bank.categories.find((c) => c.id === id) : undefined}
		<li class="slot" data-slot="{round}-{slot}">
			{#if category}
				<CategoryColumn
					{category}
					{values}
					headingLevel={3}
					position={slot + 1}
					{onedit}
					onopenclue={(row) => onopenclue(slot, row)}
					onfocusfield={(f) => onfocusfield?.(category.id, f)}
				/>
				<div class="actions">
					<Button
						variant="secondary"
						aria-label={t.board.replaceLabel(category.name.trim() || t.page.unnamedCategory)}
						onclick={() => onpick(slot)}>{t.board.replace}</Button
					>
					<Button
						variant="ghost"
						aria-label={t.board.removeFromBoardLabel(
							category.name.trim() || t.page.unnamedCategory
						)}
						onclick={() => onremove(slot)}>{t.board.removeFromBoard}</Button
					>
				</div>
			{:else}
				<div class="empty">
					<p class="what">
						{id ? t.board.missingSlot : t.board.emptySlot(slot + 1)}
					</p>
					<Button data-primary onclick={() => onpick(slot)}>{t.board.pick}</Button>
					<Button variant="secondary" onclick={() => oncreate(slot)}>{t.board.createHere}</Button>
					{#if id}
						<Button variant="ghost" onclick={() => onremove(slot)}>{t.board.removeFromBoard}</Button
						>
					{/if}
				</div>
			{/if}
		</li>
	{/each}
</ul>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(11.5rem, 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0 0 var(--space-3);
		overflow-x: auto;
		list-style: none;
		scroll-snap-type: x proximity;
	}

	.slot {
		display: grid;
		align-content: start;
		gap: var(--space-3);
		min-inline-size: 0;
		scroll-snap-align: start;
		scroll-margin-inline: var(--space-3);
	}

	.actions,
	.empty {
		display: grid;
		gap: var(--space-2);
	}

	.empty {
		align-content: start;
		min-block-size: 12rem;
		padding: var(--space-4) var(--space-3);
		border: 2px dashed rgb(255 160 180 / 0.45);
		border-radius: var(--radius-s);
		background: var(--color-unlit);
	}

	.what {
		margin: 0;
		color: var(--color-dust);
		font-weight: 650;
		text-align: center;
	}
</style>
