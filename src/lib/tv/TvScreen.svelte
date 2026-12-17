<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { tv } from '$lib/strings.ts';
	import BoardGrid from '$lib/ui/BoardGrid.svelte';
	import ConnectionBadge from '$lib/ui/ConnectionBadge.svelte';
	import Scoreline from '$lib/ui/Scoreline.svelte';
	import TvClue from './TvClue.svelte';
	import TvCodeForm from './TvCodeForm.svelte';
	import TvFinished from './TvFinished.svelte';
	import TvLobby from './TvLobby.svelte';

	let { code }: { code: string } = $props();

	const session = getSession();
	let mounted = $state(false);
	let unknown = $state<string | null>(null);
	let retry = $state(0);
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
		if (clue && ['reading', 'open', 'answering', 'revealed'].includes(view.phase))
			return `clue-${clue.cell.category}-${clue.cell.row}`;
		return 'board';
	});
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="stage">
	{#if unknown}
		<main class="center"><TvCodeForm message={unknown} /></main>
	{:else if !view}
		<main class="center"><p class="wait" role="status">{tv.connecting}</p></main>
	{:else}
		{#key scene}
			<main class="scene {scene.startsWith('clue') ? 'clue' : scene}">
				{#if view.phase === 'lobby'}
					<TvLobby {view} />
				{:else if view.phase === 'finished'}
					<TvFinished {view} />
				{:else if clue && scene.startsWith('clue')}
					<TvClue {view} {clue} />
				{:else}
					<h1 class="sr-only">{tv.scene.board}</h1>
					<div class="board"><BoardGrid board={view.board} size="tv" /></div>
					<div class="scores"><Scoreline players={view.players} size="tv" /></div>
				{/if}
			</main>
		{/key}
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
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 2.4vh;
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
		.scene.finished {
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
