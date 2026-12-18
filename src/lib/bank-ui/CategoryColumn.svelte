<script lang="ts">
	import { NAME_MAX, CLUES_PER_CATEGORY } from '../bank/limits.ts';
	import { badRows } from '../bank/ops.ts';
	import type { BankCategory } from '../bank/types.ts';
	import { bank as t } from '../strings.ts';
	import { uid } from '../ui/uid.ts';

	interface Props {
		category: BankCategory;
		values: number[];
		onedit: (c: BankCategory) => void;
		onopenclue: (row: number) => void;
		onfocusfield?: (field: string | null) => void;
		headingLevel?: 2 | 3;
		/** 1-based column on a board; part of the region name so columns stay distinct. */
		position?: number;
	}
	let {
		category,
		values,
		onedit,
		onopenclue,
		onfocusfield,
		headingLevel = 2,
		position
	}: Props = $props();

	const id = uid('col');
	const bad = $derived(new Set(badRows(category)));
	const tag = $derived(`h${headingLevel}`);
	const name = $derived(category.name.trim() || t.page.unnamedCategory);
</script>

<!-- Named by the category itself: the heading holds a field, whose value not every tool reads. -->
<section class="col" aria-label={position ? t.board.columnRegion(position, name) : name}>
	<svelte:element this={tag} class="head">
		<label class="sr-only" for="{id}-name">{t.editor.nameLabel}</label>
		<input
			id="{id}-name"
			class="name"
			type="text"
			maxlength={NAME_MAX}
			autocomplete="off"
			placeholder={t.editor.nameHint}
			value={category.name}
			oninput={(e) => onedit({ ...category, name: e.currentTarget.value })}
			onfocus={() => onfocusfield?.('name')}
			onblur={() => onfocusfield?.(null)}
		/>
	</svelte:element>
	<ul class="tiles">
		{#each values.slice(0, CLUES_PER_CATEGORY) as value, row (row)}
			{@const clue = category.clues[row]}
			{@const q = clue?.question.trim() ?? ''}
			{@const a = clue?.answer.trim() ?? ''}
			{@const ready = !bad.has(row)}
			<li>
				<button type="button" class="tile" class:ready onclick={() => onopenclue(row)}>
					<span class="value">{value}<span class="sr-only"> {t.editor.points}</span></span>
					{#if q}
						<span class="preview">{q}</span>
						{#if !a}<span class="hint">{t.editor.tileAnswerMissing}</span>{/if}
					{:else if a}
						<span class="hint">{t.editor.tileQuestionMissing}</span>
					{:else}
						<span class="hint add">{t.editor.tileEmpty}</span>
					{/if}
				</button>
			</li>
		{/each}
	</ul>
</section>

<style>
	.col {
		display: grid;
		gap: var(--space-2);
		min-inline-size: 0;
	}

	.head {
		margin: 0;
		font-size: inherit;
	}

	.name {
		inline-size: 100%;
		min-block-size: 5rem;
		padding: var(--space-3);
		border: 1px solid rgb(127 227 240 / 0.4);
		border-radius: var(--radius-s);
		background: linear-gradient(180deg, #123a44, #0b2830);
		color: var(--color-tungsten);
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 750;
		line-height: 1;
		letter-spacing: 0.04em;
		text-align: center;
		text-transform: uppercase;
		text-shadow: var(--glow-text-soft);
		box-shadow: 0 0.4rem 1rem -0.3rem rgb(127 227 240 / 0.45);
	}

	.name::placeholder {
		color: var(--color-dust);
		text-shadow: none;
		text-transform: none;
		letter-spacing: 0;
		font-family: var(--font-body);
		font-size: var(--text-md);
		font-weight: 500;
	}

	.name:hover {
		border-color: var(--color-ice);
	}

	.name:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.tiles {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tile {
		position: relative;
		isolation: isolate;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: var(--space-1);
		inline-size: 100%;
		min-block-size: 6.5rem;
		margin: 0;
		padding: var(--space-3);
		border: 1px dashed rgb(255 160 180 / 0.45);
		border-radius: var(--radius-s);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
		text-align: center;
		cursor: pointer;
		box-shadow: var(--shadow-inset);
		transition:
			border-color var(--dur-fast) var(--ease-out),
			transform var(--dur-fast) var(--ease-out);
	}

	/* A filled tile is lit like a board tile; an empty one is still dark. */
	.tile::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background:
			radial-gradient(120% 85% at 50% 0%, rgb(255 140 150 / 0.22), transparent 60%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet));
		opacity: 0.45;
	}

	.tile.ready {
		border-style: solid;
		border-color: rgb(255 160 180 / 0.4);
	}

	.tile.ready::before {
		opacity: 1;
	}

	.tile:hover {
		border-color: var(--color-tungsten);
	}

	.tile:active {
		transform: scale(0.98);
	}

	.tile:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.value {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.02em;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text);
	}

	.preview {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: var(--text-sm);
	}

	.hint {
		color: var(--color-wait);
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.hint.add {
		color: var(--color-dust);
	}

	@media (forced-colors: active) {
		.tile,
		.name {
			border: 2px solid ButtonText;
		}
	}
</style>
