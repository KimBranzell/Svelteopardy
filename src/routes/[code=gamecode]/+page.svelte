<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { normalizeCode } from '$lib/game/code.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { buzzerLabel } from '$lib/client/buzzer.ts';
	import { keepAwake } from '$lib/client/keepawake.ts';
	import { createClick } from '$lib/player/click.ts';
	import { errorText, player, ui } from '$lib/strings.ts';
	import ConnectionBadge from '$lib/ui/ConnectionBadge.svelte';
	import Countdown from '$lib/ui/Countdown.svelte';
	import JoinForm from '$lib/player/JoinForm.svelte';
	import WagerForm from '$lib/player/WagerForm.svelte';
	import FinalAnswerForm from '$lib/player/FinalAnswerForm.svelte';

	const session = getSession();
	const code = $derived(normalizeCode($page.params.code ?? '') ?? '');
	const fmt = new Intl.NumberFormat('sv-SE');

	const click = createClick(() => {
		const w = globalThis as {
			AudioContext?: typeof AudioContext;
			webkitAudioContext?: typeof AudioContext;
		};
		const Ctor = w.AudioContext ?? w.webkitAudioContext;
		return Ctor ? new Ctor() : null;
	});

	let mounted = $state(false);
	let sending = $state(false);
	let buzzError = $state<string | null>(null);
	let errorTimer: ReturnType<typeof setTimeout> | undefined;
	let now = $state(Date.now());

	onMount(() => {
		session.useRole('player');
		mounted = true;
		const wake = () => keepAwake();
		addEventListener('pointerdown', wake, { once: true });
		addEventListener('keydown', wake, { once: true });
		return () => {
			removeEventListener('pointerdown', wake);
			removeEventListener('keydown', wake);
			clearTimeout(errorTimer);
		};
	});

	// Same code -> resume with stored creds. Other code -> name form (R29).
	const joined = $derived(session.creds?.role === 'player' && session.creds.code === code);
	const view = $derived.by(() => {
		const v = session.view;
		return joined && v && v.role === 'player' && v.code === code ? v : null;
	});
	const face = $derived(view ? buzzerLabel(view, sending, now, session.offset()) : null);

	// "Tiden ute": no view arrives when my answer time runs out, so wake up once then.
	$effect(() => {
		if (!view || view.status !== 'answering' || view.deadline === null) return;
		const ms = view.deadline - (Date.now() + session.offset());
		if (ms <= 0) {
			now = Date.now();
			return;
		}
		const t = setTimeout(() => (now = Date.now()), ms + 20);
		return () => clearTimeout(t);
	});

	// A penalty lapses without a new view from the server: tick until it does.
	$effect(() => {
		if (!view || view.penalizedUntil === null) return;
		now = Date.now();
		const t = setInterval(() => (now = Date.now()), 100);
		return () => clearInterval(t);
	});

	// An error such as 'För tidigt' goes away once the buzzer is live again.
	$effect(() => {
		if (face?.status === 'open') buzzError = null;
	});

	const totalMs = $derived(
		view?.phase === 'answering' ? view.timing.answerMs : (view?.timing.buzzMs ?? 0)
	);

	function showError(text: string) {
		buzzError = text;
		clearTimeout(errorTimer);
		errorTimer = setTimeout(() => (buzzError = null), 4000);
	}

	async function buzz() {
		if (sending || !view) return;
		now = Date.now();
		// A press while the question is still being read is allowed on purpose: the
		// server answers tooEarly and applies the early-buzz penalty.
		const f = buzzerLabel(view, false, now, session.offset());
		if (!f.enabled && f.status !== 'locked') return;
		if (session.status !== 'online') {
			showError(player.offlineBuzz);
			return;
		}
		sending = true;
		buzzError = null;
		click.play();
		try {
			await session.call('player:buzz');
			navigator.vibrate?.(50);
		} catch (e) {
			showError(errorText(e as ErrorCode));
		} finally {
			sending = false;
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key !== ' ' && e.key !== 'Enter') return;
		e.preventDefault();
		if (!e.repeat) buzz();
	}

	// Pointer and keyboard are handled above; a click with detail 0 comes from AT.
	function onclick(e: MouseEvent) {
		if (e.detail === 0) buzz();
	}

	const status = $derived(face?.status ?? 'idle');
</script>

<svelte:head><title>{player.title(code || undefined)}</title></svelte:head>

{#if session.removed}
	<main class="center">
		<h1 class="msg">{player.removed}</h1>
		<a class="link" href="/">{player.removedLink}</a>
	</main>
{:else if !mounted}
	<main class="center"><p>{player.connecting}</p></main>
{:else if !joined}
	<main class="center">
		<h1>{player.join.title}</h1>
		<JoinForm {code} />
	</main>
{:else if !view || !face}
	<main class="center">
		<p role="status">{session.status === 'offline' ? player.stale : player.connecting}</p>
		<ConnectionBadge status={session.status} />
	</main>
{:else}
	<main class="screen">
		<h1 class="sr-only">{player.buzzer.region}</h1>
		<header class="top">
			<div class="who">
				<p class="name">{view.me.name}</p>
				<ConnectionBadge status={session.status} />
			</div>
			<div class="stats">
				<p class="score">
					{fmt.format(view.me.score)}<span class="sr-only">{` ${ui.points}`}</span>
				</p>
				<p class="rank">{player.me.rank(view.me.rank)}</p>
			</div>
			{#if view.clue || !view.final}
				<div class="clue">
					{#if view.clue}
						<p class="clue-text">{player.me.clue(view.clue.category, view.clue.value)}</p>
					{:else}
						<p class="clue-text muted">{player.me.noClue}</p>
					{/if}
					{#if view.deadline !== null && (view.phase === 'open' || view.phase === 'answering')}
						<div class="cd" style="--countdown-size: 3.25rem">
							<Countdown deadline={view.deadline} offset={session.offset()} {totalMs} />
						</div>
					{/if}
				</div>
			{/if}
		</header>

		{#if view.hasControl && !view.prompt}
			<p class="control" role="status">{player.control}</p>
		{/if}

		{#if view.prompt?.kind === 'wager'}
			<div class="form">
				<WagerForm kind="wager" min={view.prompt.min} max={view.prompt.max} />
			</div>
		{:else if view.prompt?.kind === 'finalWager'}
			<div class="form">
				<WagerForm
					kind="finalWager"
					min={view.prompt.min}
					max={view.prompt.max}
					current={view.prompt.current}
					category={view.final?.category}
				/>
			</div>
		{:else if view.prompt?.kind === 'finalAnswer'}
			<div class="form">
				<FinalAnswerForm
					deadline={view.prompt.deadline}
					current={view.prompt.current}
					question={view.final?.question ?? null}
					category={view.final?.category ?? null}
				/>
			</div>
		{:else if view.phase === 'finalWagering' || view.phase === 'finalAnswering'}
			<p class="notin" role="status">{player.final.notIn}</p>
		{:else}
			<div class="zone">
				<p class="err" role="alert">{buzzError ?? ''}</p>
				<button
					type="button"
					class="buzzer {status}"
					class:sending
					class:enabled={face.enabled}
					aria-disabled={face.enabled ? undefined : 'true'}
					aria-busy={sending}
					{onkeydown}
					{onclick}
					onpointerdown={(e) => {
						if (e.pointerType === 'mouse' && e.button !== 0) return;
						buzz();
					}}
					oncontextmenu={(e) => e.preventDefault()}
				>
					<span class="label">{face.label}</span>
					{#if face.sub}<span class="sub">{face.sub}</span>{/if}
				</button>
			</div>
			<p class="sr-only" aria-live="polite">{face.label}</p>
		{/if}
	</main>
{/if}

<style>
	.center {
		display: grid;
		align-content: center;
		justify-items: start;
		gap: var(--space-5);
		max-inline-size: 30rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-6) var(--space-5);
	}

	h1 {
		margin: 0;
		font-size: var(--text-3xl);
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.msg {
		font-size: var(--text-2xl);
	}

	.link {
		color: var(--color-tungsten);
		font-weight: 650;
		text-underline-offset: 0.2em;
		min-block-size: var(--target-min);
		display: inline-flex;
		align-items: center;
	}

	.screen {
		display: flex;
		flex-direction: column;
		min-block-size: 100dvh;
		padding: var(--space-3) var(--space-3) calc(var(--space-3) + env(safe-area-inset-bottom));
		gap: var(--space-3);
	}

	.top {
		display: grid;
		gap: var(--space-2);
	}

	.who {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.name {
		margin: 0;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-lg);
		font-weight: 650;
	}

	.stats {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.score {
		margin: 0;
		font-family: var(--font-display);
		font-size: 5rem;
		font-weight: 800;
		line-height: 0.95;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text);
	}

	.rank {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-ice);
	}

	.clue {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-block-size: 3.25rem;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
	}

	.clue-text {
		margin: 0;
		font-weight: 650;
	}

	.muted {
		color: var(--color-dust);
		font-weight: 500;
	}

	.control {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border: 2px solid var(--color-tungsten);
		border-radius: var(--radius-m);
		background: var(--color-velvet-lit);
		color: var(--color-tungsten);
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		letter-spacing: 0.03em;
		text-align: center;
		text-transform: uppercase;
	}

	.form {
		padding-block-end: var(--space-5);
	}

	.notin {
		margin: 0;
		padding: var(--space-4);
		border: 2px dashed var(--color-unlit-edge);
		border-radius: var(--radius-l);
		color: var(--color-dust);
		font-size: var(--text-lg);
		text-align: center;
	}

	.zone {
		flex: 1;
		display: grid;
		grid-template-rows: auto 1fr;
		gap: var(--space-2);
		min-block-size: 50dvh;
	}

	.err {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 650;
		text-align: center;
	}

	.err:not(:empty)::before {
		content: '⚠ ';
	}

	.buzzer {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: var(--space-2);
		inline-size: 100%;
		min-block-size: 40dvh;
		padding: var(--space-5);
		border: 3px solid var(--color-unlit-edge);
		border-radius: var(--radius-l);
		background: var(--color-unlit);
		color: var(--color-dust);
		font: inherit;
		text-align: center;
		touch-action: manipulation;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
		cursor: default;
		transition:
			background-color var(--dur-med) var(--ease-out),
			border-color var(--dur-med) var(--ease-out),
			box-shadow var(--dur-med) var(--ease-out),
			transform var(--dur-fast) var(--ease-out);
	}

	.label {
		font-family: var(--font-display);
		font-size: clamp(2.75rem, 17vw, 5.5rem);
		font-weight: 800;
		line-height: 0.95;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}

	.sub {
		font-size: var(--text-md);
		font-weight: 500;
	}

	/* Dashed rim = unlit; solid lit panel = pressable. Colour is never the only cue. */
	.buzzer.locked,
	.buzzer.idle,
	.buzzer.lockedOut,
	.buzzer.penalized {
		border-style: dashed;
	}

	.buzzer.penalized {
		border-color: var(--color-wait);
		color: var(--color-wait);
	}

	.buzzer.lockedOut {
		border-color: var(--color-bad);
		color: var(--color-bad);
	}

	.buzzer.otherAnswering {
		border-color: var(--color-velvet-edge);
		background: var(--color-velvet);
		color: var(--color-tungsten);
	}

	.buzzer.answering {
		border-color: var(--color-rose);
		background: var(--color-velvet-lit);
		color: var(--color-tungsten);
		box-shadow: var(--glow-rose);
	}

	.buzzer.open.enabled {
		border-color: var(--color-tungsten);
		background: var(--color-tungsten);
		color: var(--color-night);
		cursor: pointer;
		box-shadow:
			0 0 3rem rgb(255 170 120 / 0.55),
			var(--shadow-lift);
		animation: lamp 1.4s ease-in-out infinite;
	}

	.buzzer.open.enabled:active {
		transform: scale(0.97);
		background: #fff6ea;
	}

	.buzzer.sending {
		border-style: solid;
		border-color: var(--color-tungsten);
		background: var(--color-curtain-raised);
		color: var(--color-tungsten);
	}

	.buzzer:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	@keyframes lamp {
		50% {
			box-shadow:
				0 0 4.5rem rgb(255 170 120 / 0.8),
				var(--shadow-lift);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.buzzer.open.enabled {
			animation: none;
		}
	}

	@media (forced-colors: active) {
		.buzzer {
			border-color: ButtonText;
		}

		.buzzer.enabled {
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
