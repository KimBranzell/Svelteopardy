<script lang="ts">
	import type { TvView } from '$lib/game/view.ts';
	import { tv, ui } from '$lib/strings.ts';

	let { view }: { view: TvView } = $props();

	const fmt = new Intl.NumberFormat('sv-SE');
	const ranked = $derived.by(() => {
		const sorted = [...view.players].sort((a, b) => b.score - a.score);
		return sorted.map((p) => ({ ...p, rank: 1 + sorted.filter((o) => o.score > p.score).length }));
	});
	const winners = $derived(ranked.filter((p) => p.rank === 1).map((p) => p.name));
</script>

<div class="finished">
	<header>
		<h1>{tv.finished.title}</h1>
		{#if winners.length > 0}
			<p class="winner">{tv.finished.winner(winners.join(tv.finished.and))}</p>
		{/if}
	</header>
	<ol class="rank">
		{#each ranked as p, i (p.id)}
			<li class="row" class:first={p.rank === 1} style:--i={i}>
				<span class="pos"><span class="sr-only">{tv.finished.rank(p.rank)}: </span>{p.rank}</span>
				<span class="name">{p.name}</span>
				<span class="score" class:neg={p.score < 0}
					>{fmt.format(p.score)}<span class="sr-only"> {ui.points}</span></span
				>
			</li>
		{/each}
	</ol>
	{#if view.final}
		<p class="final">
			<span class="fl">{tv.final.played(view.final.category)}</span>
			{#if view.final.answer}<span>{tv.final.correctAnswer}: {view.final.answer}</span>{/if}
		</p>
	{/if}
</div>

<style>
	.finished {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		justify-items: center;
		gap: 3vh;
		block-size: 100%;
		padding-block-start: 1vh;
	}

	header {
		display: grid;
		justify-items: center;
		gap: 1vh;
		text-align: center;
	}

	h1 {
		margin: 0;
		font-size: var(--tv-text-xl);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.winner {
		margin: 0;
		font-size: var(--tv-text-md);
		font-weight: 600;
		color: var(--color-ice);
	}

	.rank {
		display: grid;
		align-content: start;
		gap: 1.6vh;
		inline-size: min(70vw, 100%);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.row {
		display: grid;
		grid-template-columns: 8vh minmax(0, 1fr) auto;
		align-items: center;
		gap: 2vw;
		padding: 1vh 2vw 1vh 1vw;
		border: 1px solid var(--color-line);
		border-radius: 1.2vh;
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
		font-size: var(--tv-text-md);
	}

	.row.first {
		border: 2px solid var(--color-rose);
		background: linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet));
		box-shadow: var(--glow-rose), var(--shadow-lift);
	}

	.pos {
		font-family: var(--font-display);
		font-size: 1.5em;
		font-weight: 800;
		line-height: 1;
		text-align: center;
		color: var(--color-ice);
		font-variant-numeric: tabular-nums;
	}

	.first .pos {
		color: var(--color-tungsten);
		text-shadow: var(--glow-text);
	}

	.name {
		min-inline-size: 0;
		overflow-wrap: anywhere;
		font-weight: 650;
		line-height: 1.1;
	}

	.score {
		line-height: 1;
		font-family: var(--font-display);
		font-size: 1.5em;
		font-weight: 800;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text-soft);
	}

	.final {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.4vh 2.4vw;
		margin: 0;
		font-size: var(--tv-text-sm);
		font-weight: 600;
		color: var(--color-dust);
	}

	.fl {
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--color-ice);
	}

	.neg {
		color: var(--color-bad);
	}

	@media (prefers-reduced-motion: no-preference) {
		.row {
			animation: rise var(--dur-slow) var(--ease-out) both;
			animation-delay: calc(var(--i) * 120ms);
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(3vh);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
