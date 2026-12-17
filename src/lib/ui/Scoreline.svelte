<script lang="ts">
	import type { PlayerId } from '../game/types.ts';
	import type { PublicPlayer } from '../game/view.ts';
	import { ui } from '../strings.ts';

	interface Props {
		players: PublicPlayer[];
		highlightId?: PlayerId;
		/** Who picks the next tile: marked with a tag, not by colour alone. */
		controlId?: PlayerId | null;
		size: 'tv' | 'compact';
	}

	let { players, highlightId, controlId = null, size }: Props = $props();

	const fmt = new Intl.NumberFormat('sv-SE');
</script>

<ul class="scoreline {size}" aria-label={ui.scoreline.label}>
	{#each players as player (player.id)}
		{@const lit = player.id === highlightId}
		<li class="plate" class:lit class:offline={!player.connected} aria-current={lit || undefined}>
			<span class="name">{player.name}</span>
			<span class="score" class:negative={player.score < 0}>
				{fmt.format(player.score)}<span class="sr-only">{` ${ui.points}`}</span>
			</span>
			{#if player.id === controlId}
				<span class="tag">{ui.scoreline.controls}</span>
			{/if}
			{#if !player.connected}
				<span class="status">
					<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
						<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7ZM12 16v5M4 4l16 16" />
					</svg>
					{ui.scoreline.disconnected}
				</span>
			{/if}
		</li>
	{/each}
</ul>

<style>
	.scoreline {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--gap);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.plate {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'name score'
			'tag tag'
			'status status';
		align-content: center;
		align-items: baseline;
		column-gap: 0.6em;
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow:
			inset 0 1px 0 rgb(255 233 207 / 0.08),
			var(--shadow-lift);
		transition:
			box-shadow var(--dur-med) var(--ease-out),
			border-color var(--dur-med) var(--ease-out),
			transform var(--dur-med) var(--ease-stage);
	}

	.name {
		grid-area: name;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.score {
		grid-area: score;
		font-family: var(--font-display);
		font-weight: 800;
		line-height: 1;
		font-variant-numeric: tabular-nums lining-nums;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text-soft);
	}

	.tag {
		grid-area: tag;
		justify-self: start;
		margin-block-start: 0.25em;
		padding: 0.1em 0.6em;
		border-radius: var(--radius-pill);
		background: var(--color-ice);
		color: var(--color-night);
		font-family: var(--font-display);
		font-size: 0.75em;
		font-weight: 800;
		letter-spacing: 0.1em;
		line-height: 1.3;
		text-transform: uppercase;
	}

	.negative {
		color: var(--color-bad);
	}

	.status {
		grid-area: status;
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35em;
		color: var(--color-dust);
		font-size: 0.8em;
		font-weight: 600;
	}

	.status svg {
		inline-size: 1.15em;
		block-size: 1.15em;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.offline .name,
	.offline .score {
		color: var(--color-faint);
		text-shadow: none;
	}

	.offline {
		border-style: dashed;
	}

	/* Highlighted (e.g. the player answering): lit rim, lamp on top, raised */
	.lit {
		border-color: var(--color-rose);
		box-shadow: var(--glow-rose), var(--shadow-lift);
		transform: translateY(-0.15em);
	}

	.lit::before {
		content: '';
		position: absolute;
		inset-block-start: -0.32em;
		inset-inline: 30%;
		block-size: 0.22em;
		border-radius: var(--radius-pill);
		background: var(--color-rose);
		box-shadow: 0 0 0.8em var(--color-rose);
	}

	/* TV: a row of plates along the bottom of the stage */
	.tv {
		--gap: 1.4vw;
		flex-wrap: nowrap;
		font-size: var(--tv-text-sm);
	}

	.tv .plate {
		flex: 1 1 0;
		min-inline-size: 0;
		max-inline-size: 22vw;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas:
			'name'
			'score'
			'tag'
			'status';
		justify-items: center;
		align-content: start;
		row-gap: 0.35em;
		padding: 1.1vh 1vw 1.5vh;
		border-radius: 1.2vh;
		border-width: 2px;
		text-align: center;
	}

	/* R26: names wrap onto up to two lines instead of truncating */
	.tv .name {
		max-inline-size: 100%;
		min-block-size: 2.2em;
		display: grid;
		align-items: center;
		overflow: visible;
		text-overflow: clip;
		white-space: normal;
		overflow-wrap: anywhere;
		text-wrap: balance;
		font-size: 0.92em;
		line-height: 1.1;
	}

	.tv .score {
		font-size: 2.1em;
	}

	.tv .status {
		justify-content: center;
	}

	.tv .tag {
		justify-self: center;
		margin-block-start: 0;
		font-size: 0.85em;
	}

	/* Compact: phone and host */
	.compact {
		--gap: var(--space-2);
		font-size: var(--text-sm);
	}

	.compact .plate {
		flex: 1 1 9rem;
		max-inline-size: 16rem;
		padding: var(--space-2) var(--space-3);
	}

	.compact .score {
		font-size: var(--text-xl);
	}

	.compact .lit {
		border-width: 2px;
	}

	@media (forced-colors: active) {
		.plate {
			border: 1px solid CanvasText;
		}

		.lit {
			border: 4px double Highlight;
		}

		.lit::before {
			background: Highlight;
		}

		.tag {
			border: 1px solid CanvasText;
			background: Canvas;
			color: CanvasText;
		}
	}
</style>
