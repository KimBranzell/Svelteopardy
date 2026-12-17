<script lang="ts">
	import type { CurrentClueView, TvView } from '$lib/game/view.ts';
	import { tv, ui } from '$lib/strings.ts';
	import Scoreline from '$lib/ui/Scoreline.svelte';

	// The "Insats!" reveal: who sets the stake, never the question (the view leaves it empty).
	let { view, clue }: { view: TvView; clue: CurrentClueView } = $props();

	const name = $derived(view.players.find((p) => p.id === view.wager?.playerId)?.name ?? '');
	const fmt = new Intl.NumberFormat('sv-SE');
</script>

<div class="wrap">
	<section class="panel" aria-labelledby="wager-title">
		<h1 id="wager-title" class="title">{tv.wager.title}</h1>
		<p class="who">{tv.wager.sets(name)}</p>
		<p class="where">
			<span class="cat">{clue.category}</span>
			<span class="val">{fmt.format(clue.value)}<span class="sr-only"> {ui.points}</span></span>
		</p>
	</section>
	<div class="scores">
		<Scoreline players={view.players} size="tv" highlightId={view.wager?.playerId} />
	</div>
</div>

<style>
	.wrap {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 2.4vh;
		block-size: 100%;
	}

	.panel {
		position: relative;
		isolation: isolate;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 3.2vh;
		min-block-size: 0;
		padding: 3vh 3vw;
		border: 2px solid rgb(255 160 180 / 0.4);
		border-radius: 1.6vh;
		text-align: center;
		background:
			radial-gradient(80% 70% at 50% 40%, rgb(255 92 122 / 0.34), transparent 70%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet) 85%);
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.4),
			inset 0 -3vh 6vh rgb(0 0 0 / 0.35),
			0 0 8vh rgb(255 92 122 / 0.3),
			var(--shadow-deep);
	}

	.title {
		margin: 0;
		font-size: 26vh;
		font-weight: 800;
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-wait);
		text-shadow:
			0 0 0.18em rgb(255 197 102 / 0.75),
			0 0.04em 0 rgb(0 0 0 / 0.4);
	}

	.who {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-xl);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.02em;
		text-wrap: balance;
		text-shadow: var(--glow-text);
	}

	.where {
		display: flex;
		align-items: baseline;
		gap: 2vw;
		margin: 0;
		font-size: var(--tv-text-lg);
		font-weight: 650;
		color: var(--color-ice);
	}

	.cat {
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.val {
		font-family: var(--font-display);
		font-weight: 800;
		color: var(--color-tungsten);
		font-variant-numeric: tabular-nums lining-nums;
	}

	@media (prefers-reduced-motion: no-preference) {
		.title {
			animation: stamp var(--dur-slow) var(--ease-stage) both;
		}

		.who,
		.where {
			animation: rise var(--dur-slow) var(--ease-out) 240ms both;
		}
	}

	@keyframes stamp {
		from {
			opacity: 0;
			transform: scale(2.2) rotate(-5deg);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(2vh);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	@media (forced-colors: active) {
		.panel {
			border: 2px solid CanvasText;
		}

		.title {
			color: CanvasText;
		}
	}
</style>
