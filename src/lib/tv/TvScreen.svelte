<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import TvSound from '$lib/sound/TvSound.svelte';
	import { tv } from '$lib/strings.ts';
	import BoardGrid from '$lib/ui/BoardGrid.svelte';
	import ConnectionBadge from '$lib/ui/ConnectionBadge.svelte';
	import Scoreline from '$lib/ui/Scoreline.svelte';
	import TvClue from './TvClue.svelte';
	import TvCodeForm from './TvCodeForm.svelte';
	import TvFinal from './TvFinal.svelte';
	import TvFinished from './TvFinished.svelte';
	import TvLobby from './TvLobby.svelte';
	import TvRoundBreak from './TvRoundBreak.svelte';
	import TvWager from './TvWager.svelte';

	let { code }: { code: string } = $props();

	const session = getSession();
	let mounted = $state(false);
	let unknown = $state<string | null>(null);
	let retry = $state(0);
	let soundPrompt = $state(false);
	const RETRY_MS = 3000;

	onMount(() => {
		session.useRole('tv');
		mounted = true;
	});

	// (Re)attach to the game whenever the socket is online. Stored creds for another
	// code are replaced only after this succeeds, so the URL's code always wins.
	$effect(() => {
		if (!mounted || session.status !== 'online') return;
		const c = code;
		void retry;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let cancelled = false;
		untrack(() => {
			session.call('tv:watch', { code: c }).then(
				() => {
					if (cancelled) return;
					unknown = null;
					session.remember({ code: c, role: 'tv' });
				},
				(err: ErrorCode) => {
					if (cancelled) return;
					if (err === 'unknownGame' || err === 'invalidCode') {
						unknown = tv.form.notFound(c);
						session.forget();
					} else {
						// Timeout or transient failure: try again instead of waiting forever.
						timer = setTimeout(() => retry++, RETRY_MS);
					}
				}
			);
		});
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	});

	const view = $derived.by(() => {
		const v = session.view;
		return v && v.role === 'tv' && v.code === code ? v : null;
	});
	const title = $derived(tv.title(code));
	const clue = $derived(view?.clue ?? null);
	const scene = $derived.by(() => {
		if (!view) return 'none';
		if (view.phase === 'lobby') return 'lobby';
		if (view.phase === 'finished') return 'finished';
		if (view.phase === 'intermission') return 'break';
		if (view.phase.startsWith('final')) return 'final';
		if (clue && view.phase === 'wager') return `wager-${clue.cell.category}-${clue.cell.row}`;
		if (clue && ['reading', 'open', 'answering', 'wagerAnswering', 'revealed'].includes(view.phase))
			return `clue-${clue.cell.category}-${clue.cell.row}`;
		return 'board';
	});
	const nameOf = (id: string | null | undefined) =>
		view?.players.find((p) => p.id === id)?.name ?? '';
	const controlName = $derived(view?.controlId ? nameOf(view.controlId) : null);

	// One polite summary line for screen readers on the scenes that have no status line of their own.
	const summary = $derived.by(() => {
		if (!view) return '';
		const f = view.final;
		switch (view.phase) {
			case 'board':
				return tv.live.board(controlName);
			case 'wager':
				return tv.live.wager(nameOf(view.wager?.playerId));
			case 'intermission':
				return tv.live.roundBreak(view.round + 1, view.round + 2);
			case 'finalCategory':
				return tv.live.finalCategory(f?.category ?? '');
			case 'finalWagering': {
				const done = f?.wageredIds.length ?? 0;
				const total = f?.playerIds.length ?? 0;
				return tv.live.finalWagering(done, total);
			}
			case 'finalAnswering':
				return tv.live.finalAnswering;
			case 'finalReveal': {
				const r = f?.reveal;
				if (!r) return '';
				return r.correct === null
					? tv.live.finalReveal(nameOf(r.playerId))
					: tv.live.finalJudged(nameOf(r.playerId), r.correct);
			}
			default:
				return '';
		}
	});
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="stage">
	<div class="view" class:reserved={soundPrompt}>
		{#if unknown}
			<main class="center"><TvCodeForm message={unknown} /></main>
		{:else if !view}
			<main class="center"><p class="wait" role="status">{tv.connecting}</p></main>
		{:else}
			{#key scene}
				<main class="scene {scene.startsWith('clue') ? 'clue' : scene.split('-')[0]}">
					{#if view.phase === 'lobby'}
						<TvLobby {view} />
					{:else if view.phase === 'finished'}
						<TvFinished {view} />
					{:else if view.phase === 'intermission'}
						<TvRoundBreak {view} />
					{:else if view.final && scene === 'final'}
						<TvFinal {view} final={view.final} />
					{:else if clue && scene.startsWith('wager')}
						<TvWager {view} {clue} />
					{:else if clue && scene.startsWith('clue')}
						<TvClue {view} {clue} />
					{:else}
						<h1 class="sr-only">{tv.scene.board}</h1>
						<div class="board"><BoardGrid board={view.board} size="tv" /></div>
						<div class="bar">
							{#if controlName}
								<p class="picks">{tv.control.picks(controlName)}</p>
							{:else}
								<span></span>
							{/if}
							{#if view.roundCount > 1}
								<p class="round">{tv.control.round(view.round + 1, view.roundCount)}</p>
							{/if}
						</div>
						<div class="scores">
							<Scoreline players={view.players} size="tv" controlId={view.controlId} />
						</div>
					{/if}
				</main>
			{/key}
		{/if}
	</div>

	<p class="sr-only" role="status">{summary}</p>

	{#if view}
		<TvSound {view} bind:locked={soundPrompt} />
	{/if}

	{#if session.status !== 'online' && view}
		<div class="conn" role="status">
			<ConnectionBadge status={session.status} />
			<span>{tv.offline}</span>
		</div>
	{/if}
</div>

<style>
	.stage {
		position: fixed;
		inset: 0;
		overflow: hidden;
	}

	.view {
		position: absolute;
		inset: 0;
	}

	/* Room for the sound prompt, so it never covers the scene. */
	.view.reserved {
		inset-block-end: 10vh;
	}

	.center {
		display: grid;
		place-items: center;
		block-size: 100%;
		padding: 4vh 4vw;
	}

	.wait {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-lg);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.scene {
		block-size: 100%;
		padding: 2.4vh 2.2vw;
	}

	.scene.board {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto auto;
		gap: 1.6vh;
	}

	.bar {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 3vw;
		padding-inline: 0.6vw;
	}

	.picks {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-lg);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-ice);
		text-shadow: 0 0 0.5em rgb(127 227 240 / 0.45);
	}

	.round {
		margin: 0;
		margin-inline-start: auto;
		font-size: var(--tv-text-sm);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.board,
	.scores {
		min-block-size: 0;
	}

	@media (prefers-reduced-motion: no-preference) {
		.scene.clue {
			animation: zoom-in var(--dur-scene) var(--ease-out) both;
		}

		.scene.lobby,
		.scene.finished,
		.scene.break,
		.scene.final,
		.scene.wager {
			animation: fade-up var(--dur-scene) var(--ease-out) both;
		}
	}

	@keyframes zoom-in {
		from {
			opacity: 0;
			transform: scale(0.8);
			filter: brightness(1.8);
		}
		to {
			opacity: 1;
			transform: none;
			filter: none;
		}
	}

	@keyframes fade-up {
		from {
			opacity: 0;
			transform: translateY(2vh);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	.conn {
		position: absolute;
		inset-block-start: 1.6vh;
		inset-inline-end: 1.6vw;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 1vw;
		padding: 1vh 1.4vw;
		border-radius: var(--radius-pill);
		background: rgb(18 7 12 / 0.92);
		border: 2px solid var(--color-wait);
		font-size: var(--tv-text-sm);
		font-weight: 600;
		color: var(--color-tungsten);
	}
</style>
