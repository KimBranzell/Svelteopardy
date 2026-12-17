<script lang="ts">
	import type { FinalView, TvView } from '$lib/game/view.ts';
	import { FINAL_ANSWER_MS } from '$lib/game/constants.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { tv, ui } from '$lib/strings.ts';
	import Countdown from '$lib/ui/Countdown.svelte';
	import Scoreline from '$lib/ui/Scoreline.svelte';

	let { view, final }: { view: TvView; final: FinalView } = $props();

	const session = getSession();
	const fmt = new Intl.NumberFormat('sv-SE');
	// Finalists are those above 0 when wagering opens; scores do not change until the reveal.
	const finalists = $derived(
		view.players.filter(
			(p) => p.score > 0 || final.wageredIds.includes(p.id) || final.answeredIds.includes(p.id)
		)
	);
	const ticks = $derived(
		finalists.map((p) => ({
			...p,
			done: (view.phase === 'finalAnswering' ? final.answeredIds : final.wageredIds).includes(p.id)
		}))
	);
	const everyone = $derived(ticks.length > 0 && ticks.every((t) => t.done));
	const reveal = $derived(final.reveal);
	const who = $derived(view.players.find((p) => p.id === reveal?.playerId) ?? null);
	const judged = $derived(reveal?.correct !== null && reveal?.correct !== undefined);
	const qlen = $derived(final.question?.length ?? 0);
	const qsize = $derived(qlen <= 90 ? 'l' : qlen <= 180 ? 'm' : qlen <= 300 ? 's' : 'xs');
</script>

<div class="wrap">
	<header>
		<p class="eyebrow">{tv.final.title}</p>
		{#if view.phase !== 'finalCategory'}<h1 class="cat">{final.category}</h1>{/if}
	</header>

	<section class="main" aria-label={tv.final.title}>
		{#if view.phase === 'finalCategory'}
			<h1 class="big">{final.category}</h1>
		{:else if view.phase === 'finalWagering'}
			<h2 class="sub">{everyone ? tv.final.everyone : tv.final.wagering}</h2>
			<ul class="ticks">
				{#each ticks as t (t.id)}
					<li class="tick" class:done={t.done}>
						<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
							{#if t.done}<path d="m4 12.5 5 5L20 6.5" />{:else}<circle
									cx="12"
									cy="12"
									r="6"
								/>{/if}
						</svg>
						<span class="name">{t.name}</span>
						<span class="state">{t.done ? tv.final.wageredLabel : tv.final.notWageredLabel}</span>
					</li>
				{/each}
			</ul>
		{:else if view.phase === 'finalAnswering'}
			<p class="q {qsize}">{final.question}</p>
			<div class="foot">
				<ul class="chips">
					{#each ticks as t (t.id)}
						<li class="chip" class:done={t.done}>
							<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
								{#if t.done}<path d="m4 12.5 5 5L20 6.5" />{:else}<circle
										cx="12"
										cy="12"
										r="6"
									/>{/if}
							</svg>
							<span>{t.name}</span>
							<span class="sr-only">{t.done ? tv.final.answered : tv.final.notAnswered}</span>
						</li>
					{/each}
				</ul>
				<div class="timer" style:--countdown-size="17vh">
					<Countdown deadline={view.deadline} offset={session.offset()} totalMs={FINAL_ANSWER_MS} />
				</div>
			</div>
		{:else if view.phase === 'finalReveal' && reveal && who}
			<p class="q small">{final.question}</p>
			<div class="card">
				<p class="label">{tv.final.answeredBy(who.name)}</p>
				<p class="answer" class:none={!reveal.answer}>{reveal.answer || tv.final.emptyAnswer}</p>
			</div>
			{#if final.answer !== null}
				<p class="correct">
					<span class="label">{tv.final.correctAnswer}</span>
					<span class="text">{final.answer}</span>
				</p>
			{/if}
			{#if judged}
				<p class="verdict" class:good={reveal.correct} class:bad={!reveal.correct}>
					<span class="mark">{reveal.correct ? tv.final.right : tv.final.wrong}</span>
					<span class="stake">{tv.final.stake(reveal.wager ?? 0)}</span>
					<span class="now"
						>{tv.final.newScore}
						<strong>{fmt.format(who.score)}</strong><span class="sr-only"> {ui.points}</span></span
					>
				</p>
			{/if}
		{/if}
	</section>

	<div class="scores">
		<Scoreline
			players={view.players}
			size="tv"
			highlightId={view.phase === 'finalReveal' ? reveal?.playerId : undefined}
		/>
	</div>
</div>

<style>
	.wrap {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: 2vh;
		block-size: 100%;
	}

	header {
		display: grid;
		justify-items: center;
		gap: 0.6vh;
		text-align: center;
	}

	.eyebrow {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-sm);
		font-weight: 800;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--color-wait);
	}

	.cat {
		margin: 0;
		font-size: var(--tv-text-lg);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-ice);
		text-shadow: none;
	}

	.main {
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 3vh;
		min-block-size: 0;
		padding: 2vh 3vw;
		border: 2px solid rgb(255 160 180 / 0.4);
		border-radius: 1.6vh;
		text-align: center;
		background: radial-gradient(90% 70% at 50% 0%, rgb(255 140 150 / 0.24), transparent 65%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet) 85%);
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.4),
			inset 0 -3vh 6vh rgb(0 0 0 / 0.35),
			var(--shadow-deep);
	}

	.big {
		margin: 0;
		max-inline-size: 84vw;
		font-family: var(--font-display);
		font-size: 20vh;
		font-weight: 800;
		line-height: 0.95;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		text-wrap: balance;
		text-shadow: var(--glow-text);
	}

	.sub {
		margin: 0;
		font-size: var(--tv-text-lg);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-tungsten);
	}

	.ticks,
	.chips {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 2vh 2vw;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tick {
		display: grid;
		grid-template-columns: auto auto;
		grid-template-areas:
			'icon name'
			'icon state';
		align-items: center;
		justify-items: start;
		column-gap: 1.2vw;
		min-inline-size: 22vw;
		padding: 1.4vh 2vw 1.4vh 1.4vw;
		border: 2px dashed var(--color-faint);
		border-radius: 1.4vh;
		background: rgb(18 7 12 / 0.55);
		font-size: var(--tv-text-md);
	}

	.tick.done {
		border-style: solid;
		border-color: var(--color-ok);
		box-shadow: 0 0 3vh rgb(94 230 160 / 0.25);
	}

	.tick svg {
		grid-area: icon;
		inline-size: 8vh;
		block-size: 8vh;
	}

	.chip svg {
		inline-size: 4vh;
		block-size: 4vh;
	}

	svg {
		fill: none;
		stroke: var(--color-faint);
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.done svg {
		stroke: var(--color-ok);
		stroke-width: 3;
	}

	.tick .name {
		grid-area: name;
		font-weight: 700;
		line-height: 1.1;
	}

	.tick .state {
		grid-area: state;
		font-size: 0.7em;
		font-weight: 600;
		color: var(--color-dust);
	}

	.tick.done .state {
		color: var(--color-ok);
	}

	.q {
		margin: 0;
		max-inline-size: 84vw;
		font-weight: 650;
		line-height: 1.16;
		text-wrap: balance;
		text-shadow: 0 0.2vh 1.2vh rgb(0 0 0 / 0.45);
	}

	.q.l {
		font-size: 8vh;
	}

	.q.m {
		font-size: 6vh;
	}

	.q.s {
		font-size: 4.6vh;
	}

	.q.xs {
		font-size: 3.6vh;
	}

	.q.small {
		font-size: 3.2vh;
		font-weight: 500;
		color: var(--color-dust);
	}

	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 3vw;
		inline-size: 100%;
	}

	.chips {
		justify-content: flex-start;
		gap: 1.2vh 1.2vw;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.6vw;
		padding: 0.8vh 1.4vw 0.8vh 0.8vw;
		border: 2px dashed var(--color-faint);
		border-radius: var(--radius-pill);
		background: rgb(18 7 12 / 0.55);
		font-size: var(--tv-text-sm);
		font-weight: 650;
	}

	.chip.done {
		border-style: solid;
		border-color: var(--color-ok);
	}

	.card {
		display: grid;
		justify-items: center;
		gap: 1vh;
		padding: 2.4vh 4vw 3vh;
		max-inline-size: 84vw;
		border: 2px solid var(--color-rose);
		border-radius: 1.4vh;
		background: rgb(18 7 12 / 0.7);
		box-shadow: var(--glow-rose);
	}

	.label {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-sm);
		font-weight: 800;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.answer {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-xl);
		font-weight: 800;
		line-height: 1;
		text-wrap: balance;
		overflow-wrap: anywhere;
		text-shadow: var(--glow-text);
	}

	.answer.none {
		font-size: var(--tv-text-lg);
		font-weight: 600;
		color: var(--color-dust);
		text-shadow: none;
	}

	.correct {
		display: flex;
		align-items: baseline;
		gap: 2vw;
		margin: 0;
	}

	.correct .label {
		color: var(--color-ice);
	}

	.correct .text {
		font-family: var(--font-display);
		font-size: var(--tv-text-lg);
		font-weight: 800;
		color: var(--color-ice);
		overflow-wrap: anywhere;
	}

	.verdict {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: center;
		gap: 1vh 3vw;
		margin: 0;
		font-family: var(--font-display);
		font-weight: 800;
		font-size: var(--tv-text-md);
	}

	.verdict .mark {
		font-size: var(--tv-text-xl);
		line-height: 1;
		text-transform: uppercase;
	}

	.verdict.good .mark {
		color: var(--color-ok);
	}

	.verdict.bad .mark {
		color: var(--color-bad);
	}

	.verdict .now strong {
		font-size: 1.4em;
		color: var(--color-tungsten);
		font-variant-numeric: tabular-nums lining-nums;
	}

	@media (prefers-reduced-motion: no-preference) {
		.verdict .mark {
			display: inline-block;
			animation: stamp var(--dur-slow) var(--ease-stage) both;
		}

		.card {
			animation: rise var(--dur-slow) var(--ease-out) both;
		}

		.tick.done {
			animation: pop var(--dur-med) var(--ease-stage) both;
		}
	}

	@keyframes stamp {
		from {
			opacity: 0;
			transform: scale(2) rotate(-6deg);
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

	@keyframes pop {
		from {
			transform: scale(0.94);
		}
		to {
			transform: none;
		}
	}

	@media (forced-colors: active) {
		.main,
		.card,
		.tick,
		.chip {
			border: 2px solid CanvasText;
		}

		svg,
		.done svg {
			stroke: CanvasText;
		}
	}
</style>
