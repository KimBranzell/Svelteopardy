<script lang="ts">
	import type { CellRef } from '../game/types.ts';
	import type { BoardView } from '../game/view.ts';
	import { host, ui } from '../strings.ts';
	import { uid } from './uid.ts';

	interface Props {
		board: BoardView;
		onSelect?: (cell: CellRef) => void;
		size: 'tv' | 'host';
		/** Host view only: where the wager tiles (insatsrutor) are. Never passed on the TV. */
		wagerCells?: CellRef[];
	}

	let { board, onSelect, size, wagerCells = [] }: Props = $props();
	const isWager = (c: number, r: number) =>
		size === 'host' && wagerCells.some((w) => w.category === c && w.row === r);

	const id = uid('board');
	const interactive = $derived(onSelect !== undefined);
</script>

<div
	class="board {size}"
	role="group"
	aria-label={ui.board.label}
	style:--cols={board.categories.length}
	style:--rows={board.values.length}
>
	{#each board.categories as category, c (c)}
		<div class="col" role="group" aria-labelledby="{id}-c{c}">
			<div class="head">
				{#if size === 'host'}
					<kbd class="key" aria-hidden="true">{c + 1}</kbd>
				{/if}
				<span class="name" id="{id}-c{c}">{category}</span>
			</div>
			{#each board.values as value, r (r)}
				{@const played = board.played[c]?.[r] ?? false}
				{@const wager = !played && isWager(c, r)}
				{#if interactive}
					<button
						type="button"
						class="tile"
						class:played
						style:--c={c}
						style:--r={r}
						disabled={played}
						aria-label={played
							? `${ui.board.tile(category, value)}, ${ui.board.played}`
							: wager
								? `${ui.board.tile(category, value)}, ${host.round.wagerTile}`
								: ui.board.tile(category, value)}
						onclick={() => onSelect?.({ category: c, row: r })}
					>
						{#if !played}<span class="value">{value}</span>{/if}
						{#if wager}
							<svg class="wager" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
								<path d="M8 1 15 8 8 15 1 8Z" />
								<path d="M8 4.5v4M8 10.5v1" />
							</svg>
						{/if}
					</button>
				{:else}
					<div class="tile" class:played style:--c={c} style:--r={r}>
						{#if played}
							<span class="sr-only">{value} {ui.points}, {ui.board.played}</span>
						{:else}
							<span class="value">{value}</span><span class="sr-only">{` ${ui.points}`}</span>
							{#if wager}
								<svg class="wager" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
									<path d="M8 1 15 8 8 15 1 8Z" />
									<path d="M8 4.5v4M8 10.5v1" />
								</svg>
								<span class="sr-only">{host.round.wagerTile}</span>
							{/if}
						{/if}
					</div>
				{/if}
			{/each}
		</div>
	{/each}
</div>

<style>
	.board {
		--gap: var(--space-2);
		container-type: inline-size;
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		grid-template-rows: auto repeat(var(--rows), 1fr);
		gap: var(--gap);
		inline-size: 100%;
	}

	.col {
		display: grid;
		grid-row: 1 / -1;
		grid-template-rows: subgrid;
	}

	@supports not (grid-template-rows: subgrid) {
		.col {
			grid-template-rows: minmax(var(--head-min, 3rem), auto) repeat(var(--rows), 1fr);
			row-gap: var(--gap);
		}
	}

	/* Category header: a dark plate with a cool rim-light strip underneath */
	.head {
		position: relative;
		display: grid;
		place-items: center;
		padding: var(--space-2) var(--space-1);
		border-radius: var(--radius-s) var(--radius-s) 0 0;
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow:
			inset 0 1px 0 rgb(255 233 207 / 0.08),
			0 2px 0 var(--color-ice),
			0 0.4rem 1rem -0.3rem rgb(127 227 240 / 0.45);
		text-align: center;
	}

	.name {
		font-family: var(--font-display);
		font-weight: 750;
		line-height: 1;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-wrap: balance;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	/* Tile: a lit panel. ::before is the light; a played tile switches it off. */
	.tile {
		position: relative;
		isolation: isolate;
		display: grid;
		place-items: center;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-unlit-edge);
		border-radius: var(--radius-s);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
		box-shadow: var(--shadow-inset);
		transition:
			box-shadow var(--dur-slow) var(--ease-out),
			border-color var(--dur-slow) var(--ease-out),
			transform var(--dur-fast) var(--ease-out);
	}

	.tile::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background:
			radial-gradient(120% 85% at 50% 0%, rgb(255 140 150 / 0.22), transparent 60%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet));
		opacity: 1;
		transition: opacity var(--dur-slow) var(--ease-out);
	}

	.tile:not(.played) {
		border-color: rgb(255 160 180 / 0.32);
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.35),
			inset 0 -0.6rem 1.2rem rgb(0 0 0 / 0.3),
			var(--shadow-lift);
	}

	.tile.played::before {
		opacity: 0;
	}

	.value {
		font-family: var(--font-display);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.02em;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text);
	}

	/* TV: huge, luminous, non-interactive */
	.tv {
		--gap: 1.1vh;
		block-size: 100%;
	}

	.tv .head {
		min-block-size: 11vh;
		padding: 1vh 0.8vw;
	}

	.tv .name {
		font-size: min(var(--tv-text-md), calc(100cqi / var(--cols) * 0.13));
	}

	.tv .tile {
		container-type: size;
		min-block-size: 6vh;
		border-radius: 0.9vh;
	}

	.tv .tile:not(.played) {
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.35),
			inset 0 -1.2vh 2.4vh rgb(0 0 0 / 0.3),
			var(--glow-tile),
			var(--shadow-lift);
	}

	.tv .value {
		/* Sized by the tile itself so values never outgrow their panel */
		font-size: min(92cqh, 40cqw);
	}

	@media (prefers-reduced-motion: no-preference) {
		.tv .tile {
			animation: power-on var(--dur-scene) var(--ease-out) both;
			animation-delay: calc((var(--c) + var(--r)) * 55ms);
		}
	}

	@keyframes power-on {
		from {
			opacity: 0;
			filter: brightness(0.4);
			transform: scale(0.94);
		}
		60% {
			filter: brightness(1.25);
		}
		to {
			opacity: 1;
			filter: none;
			transform: none;
		}
	}

	/* Host: dense, keyboard-first */
	.host {
		--gap: var(--space-1);
	}

	.host .head {
		min-block-size: 3.25rem;
		padding: var(--space-2) var(--space-1) var(--space-1);
	}

	.host .name {
		font-size: var(--text-sm);
	}

	.key {
		position: absolute;
		inset-block-start: 3px;
		inset-inline-start: 4px;
		font-family: var(--font-body);
		font-size: 0.6875rem;
		font-weight: 600;
		line-height: 1;
		color: var(--color-faint);
	}

	.host .tile {
		min-block-size: max(var(--target-min), 3.25rem);
	}

	.host .value {
		font-size: var(--text-xl);
		text-shadow: var(--glow-text-soft);
	}

	.wager {
		position: absolute;
		inset-block-end: 4px;
		inset-inline-end: 4px;
		inline-size: 1rem;
		block-size: 1rem;
		fill: none;
		stroke: var(--color-ice);
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	button.tile:not(:disabled) {
		cursor: pointer;
	}

	button.tile:disabled {
		cursor: default;
	}

	@media (hover: hover) {
		button.tile:not(:disabled):hover {
			border-color: rgb(255 210 190 / 0.7);
			transform: translateY(-1px);
		}

		button.tile:not(:disabled):hover::before {
			filter: brightness(1.2);
		}
	}

	button.tile:not(:disabled):active {
		transform: scale(0.97);
	}

	button.tile:focus-visible {
		z-index: 1;
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	@media (max-width: 30rem) {
		.host .name {
			font-size: var(--text-xs);
			letter-spacing: 0.02em;
		}

		.host .value {
			font-size: var(--text-lg);
		}
	}

	@media (forced-colors: active) {
		.tile,
		.head {
			border: 1px solid CanvasText;
		}

		.tile.played {
			border-style: dashed;
			border-color: GrayText;
		}

		.value {
			text-shadow: none;
		}
	}
</style>
