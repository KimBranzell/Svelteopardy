<script lang="ts">
	import type { TvView } from '$lib/game/view.ts';
	import { tv } from '$lib/strings.ts';
	import Scoreline from '$lib/ui/Scoreline.svelte';

	// Between rounds `view.round` is still the finished round (0-based); the next is round + 2 for people.
	let { view }: { view: TvView } = $props();
</script>

<div class="wrap">
	<header>
		<p class="done">{tv.round.done(view.round + 1)}</p>
		<h1>{tv.round.next(view.round + 2)}</h1>
		<p class="soon">{tv.round.soon}</p>
	</header>
	<section class="scores" aria-labelledby="standings">
		<h2 id="standings">{tv.round.standings}</h2>
		<Scoreline players={view.players} size="tv" />
	</section>
</div>

<style>
	.wrap {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 3vh;
		block-size: 100%;
	}

	header {
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 3vh;
		text-align: center;
	}

	h1 {
		margin: 0;
		font-size: 24vh;
		font-weight: 800;
		line-height: 1.1;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-ice);
		text-shadow:
			0 0 0.2em rgb(127 227 240 / 0.55),
			0 0.04em 0 rgb(0 0 0 / 0.4);
	}

	.done {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-lg);
		font-weight: 800;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.soon {
		margin: 0;
		font-size: var(--tv-text-md);
		font-weight: 600;
		color: var(--color-dust);
	}

	.scores {
		display: grid;
		gap: 1.4vh;
	}

	h2 {
		margin: 0;
		text-align: center;
		font-size: var(--tv-text-sm);
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	@media (prefers-reduced-motion: no-preference) {
		h1 {
			animation: stamp var(--dur-slow) var(--ease-stage) both;
		}
	}

	@keyframes stamp {
		from {
			opacity: 0;
			transform: scale(1.8);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
