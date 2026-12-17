<script lang="ts">
	import type { CurrentClueView, TvView, WagerView } from '$lib/game/view.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { tv, ui } from '$lib/strings.ts';
	import Countdown from '$lib/ui/Countdown.svelte';
	import Scoreline from '$lib/ui/Scoreline.svelte';

	let { view, clue }: { view: TvView; clue: CurrentClueView } = $props();

	const session = getSession();
	const nameOf = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? '';
	const answering = $derived(nameOf(view.answeringPlayerId));
	const correct = $derived(view.correctPlayerId ? nameOf(view.correctPlayerId) : null);
	const revealed = $derived(view.phase === 'revealed');
	const counting = $derived(view.phase === 'open' || view.phase === 'answering');
	const totalMs = $derived(view.phase === 'answering' ? view.timing.answerMs : view.timing.buzzMs);
	const len = $derived(clue.question.length);
	const size = $derived(
		len <= 60
			? 'l'
			: len <= 110
				? 'm'
				: len <= 180
					? 's'
					: len <= 260
						? 'xs'
						: len <= 400
							? 'xxs'
							: 'xxxs'
	);
	const fmt = new Intl.NumberFormat('sv-SE');

	// An insatsruta clue: the stake is public from wagerAnswering. The revealed view no longer
	// carries it, so keep what this scene has already been shown for the result line.
	let seen = $state<WagerView | null>(null);
	$effect(() => {
		if (view.wager && view.wager.amount !== null) seen = view.wager;
	});
	const stake = $derived(seen && seen.amount !== null ? seen.amount : null);
	const stakeName = $derived(nameOf(seen?.playerId ?? null));
	const wagerAnswering = $derived(view.phase === 'wagerAnswering');

	// Spec §1: once the answer time has run out the TV says "Tiden ute" (the host still
	// judges). No view arrives at that moment, so wake up once at the deadline.
	let now = $state(Date.now());
	$effect(() => {
		if (view.phase !== 'answering' || view.deadline === null) return;
		const ms = view.deadline - (Date.now() + session.offset());
		now = Date.now();
		if (ms <= 0) return;
		const t = setTimeout(() => (now = Date.now()), ms + 20);
		return () => clearTimeout(t);
	});
	const timeUp = $derived(
		(view.phase === 'answering' &&
			view.deadline !== null &&
			now + session.offset() >= view.deadline) ||
			(view.phase === 'revealed' && view.timedOut && !correct)
	);
	const statusText = $derived.by(() => {
		switch (view.phase) {
			case 'reading':
				return tv.status.reading;
			case 'open':
				return tv.status.open;
			case 'answering':
			case 'wagerAnswering':
				return tv.status.answering(answering);
			default:
				return correct
					? `${tv.status.correct} ${correct}`
					: timeUp
						? `${tv.status.timeUp}. ${tv.status.nobody}`
						: tv.status.nobody;
		}
	});
</script>

<div class="wrap">
	<section class="panel" class:revealed aria-labelledby="clue-cat">
		<header>
			<h1 id="clue-cat" class="cat">{clue.category}</h1>
			<p class="value">{fmt.format(clue.value)}<span class="sr-only"> {ui.points}</span></p>
		</header>

		<div class="body {size}">
			<p class="q {size}" class:small={revealed}>{clue.question}</p>
			{#if revealed && clue.answer !== undefined}
				<div class="a">
					<p class="label">{tv.answer}</p>
					<p class="text">{clue.answer}</p>
				</div>
			{/if}
		</div>

		<footer>
			<p
				class="status {view.phase}"
				class:good={revealed && correct}
				class:bad={revealed && !correct}
				role="status"
			>
				{#if view.phase === 'answering' && timeUp}
					<span class="mark">{tv.status.timeUp}</span>
					<span class="who">{answering}</span> <span class="verb">{tv.status.answerVerb}</span>
				{:else if view.phase === 'answering' || wagerAnswering}
					<span class="who">{answering}</span> <span class="verb">{tv.status.answerVerb}</span>
					{#if wagerAnswering && view.wager?.amount != null}
						<span class="stake">{tv.wager.stake(view.wager.amount)}</span>
					{/if}
				{:else if revealed && correct}
					<span class="mark">{tv.status.correct}</span>
					<span class="who">{correct}</span>
					<span class="gain">{tv.status.gain(stake ?? clue.value)}</span>
				{:else if revealed && stake !== null}
					<span class="mark">{tv.wager.wrong}</span>
					<span class="who">{stakeName}</span>
					<span class="loss">{`\u2212${stake}`}</span>
				{:else}
					{statusText}
				{/if}
			</p>
			{#if counting}
				<div class="timer" style:--countdown-size="17vh">
					<Countdown deadline={view.deadline} offset={session.offset()} {totalMs} />
				</div>
			{/if}
		</footer>
	</section>

	<div class="scores">
		<Scoreline
			players={view.players}
			size="tv"
			highlightId={view.answeringPlayerId ?? view.correctPlayerId ?? undefined}
		/>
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
		grid-template-rows: auto minmax(0, 1fr) auto;
		min-block-size: 0;
		padding: 3vh 3vw 2.4vh;
		border: 2px solid rgb(255 160 180 / 0.4);
		border-radius: 1.6vh;
		background: radial-gradient(90% 70% at 50% 0%, rgb(255 140 150 / 0.24), transparent 65%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet) 85%);
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.4),
			inset 0 -3vh 6vh rgb(0 0 0 / 0.35),
			0 0 6vh rgb(255 92 122 / 0.22),
			var(--shadow-deep);
	}

	header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 3vw;
	}

	.cat {
		margin: 0;
		padding-block-end: 1vh;
		border-block-end: 0.5vh solid var(--color-ice);
		box-shadow: 0 0.6vh 1.2vh -0.8vh rgb(127 227 240 / 0.7);
		font-size: var(--tv-text-lg);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-ice);
		text-shadow: none;
	}

	.value {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-hero);
		font-weight: 800;
		line-height: 0.8;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text);
	}

	.body {
		overflow: hidden;
		padding: 1.4vh 1.4vw 2vh;
		display: grid;
		align-content: safe center;
		justify-items: center;
		gap: 4vh;
		min-block-size: 0;
		text-align: center;
	}

	.q {
		margin: 0;
		max-inline-size: 84vw;
		font-family: var(--font-body);
		font-weight: 650;
		line-height: 1.16;
		text-wrap: balance;
		text-shadow: 0 0.2vh 1.2vh rgb(0 0 0 / 0.45);
	}

	.q.l {
		font-size: 9vh;
	}

	.q.m {
		font-size: 7vh;
	}

	.q.s {
		font-size: 5.6vh;
	}

	.q.xs {
		font-size: 5.2vh;
	}

	.q.xxs {
		font-size: 4.2vh;
	}

	.q.xxxs {
		font-size: 3.4vh;
	}

	.q.small {
		font-size: var(--tv-text-md);
		font-weight: 500;
		color: var(--color-dust);
	}

	.q.small.s,
	.q.small.xs {
		font-size: 3.4vh;
	}

	.q.small.xxs,
	.q.small.xxxs {
		font-size: 3vh;
	}

	.body.s,
	.body.xs,
	.body.xxs,
	.body.xxxs {
		gap: 2vh;
	}

	.body.s .a,
	.body.xs .a,
	.body.xxs .a,
	.body.xxxs .a {
		padding: 1.4vh 4vw 1.8vh;
	}

	.body.s .text,
	.body.xs .text,
	.body.xxs .text,
	.body.xxxs .text {
		font-size: 7vh;
	}

	.a {
		display: grid;
		justify-items: center;
		gap: 1vh;
		padding: 2.4vh 4vw 3vh;
		border: 2px solid var(--color-ice);
		border-radius: 1.4vh;
		background: rgb(18 7 12 / 0.7);
		box-shadow: var(--glow-ice);
		max-inline-size: 84vw;
	}

	.label {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-sm);
		font-weight: 800;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--color-ice);
	}

	.text {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-xl);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.02em;
		text-wrap: balance;
		text-shadow: var(--glow-text);
	}

	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 3vw;
		min-block-size: 17vh;
	}

	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.2em 0.35em;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-xl);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}

	.status.open {
		color: var(--color-ok);
		text-shadow: 0 0 0.4em rgb(94 230 160 / 0.5);
	}

	.status.reading {
		color: var(--color-dust);
		font-size: var(--tv-text-lg);
	}

	.status.answering .who {
		color: var(--color-rose);
		text-shadow: 0 0 0.4em rgb(255 92 122 / 0.55);
	}

	.status.answering .verb {
		font-size: 0.6em;
		color: var(--color-tungsten);
	}

	.status .stake {
		flex-basis: 100%;
		font-size: 0.5em;
		color: var(--color-wait);
		letter-spacing: 0.06em;
	}

	.status .loss {
		margin-inline-start: 0.3em;
		color: var(--color-bad);
	}

	.status.answering .mark {
		flex-basis: 100%;
		font-size: 0.6em;
		color: var(--color-wait);
	}

	.status.good {
		color: var(--color-ok);
	}

	.status.good .who {
		color: var(--color-tungsten);
	}

	.status .gain {
		margin-inline-start: 0.3em;
		color: var(--color-ok);
	}

	.status.bad {
		color: var(--color-bad);
		font-size: var(--tv-text-lg);
	}

	.status.bad .who {
		color: var(--color-tungsten);
	}

	@media (prefers-reduced-motion: no-preference) {
		.status.good .mark {
			display: inline-block;
			animation: stamp var(--dur-slow) var(--ease-stage) both;
		}

		.a {
			animation: reveal var(--dur-slow) var(--ease-out) both;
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

	@keyframes reveal {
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
		.panel,
		.a {
			border: 2px solid CanvasText;
		}
	}
</style>
