<script lang="ts">
	import { onMount } from 'svelte';
	import type { Action, ErrorCode } from '$lib/game/types.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { createKeymap, isTypingTarget } from '$lib/client/keymap.ts';
	import { isLocalHostname } from '$lib/client/lan.ts';
	import { useLan } from '$lib/client/lan.svelte.ts';
	import { errorText, host } from '$lib/strings.ts';
	import BoardGrid from '$lib/ui/BoardGrid.svelte';
	import Button from '$lib/ui/Button.svelte';
	import ConnectionBadge from '$lib/ui/ConnectionBadge.svelte';
	import HostMenu from '$lib/host/HostMenu.svelte';
	import SoundDialog from '$lib/host/SoundDialog.svelte';
	import Lobby from '$lib/host/Lobby.svelte';
	import Panel from '$lib/host/Panel.svelte';
	import ScoreRow from '$lib/host/ScoreRow.svelte';

	const session = getSession();
	const lan = useLan();
	const keymap = createKeymap();

	let mounted = $state(false);
	let local = $state(false);
	let error = $state<string | null>(null);
	let inflight = $state(0);
	const busy = $derived(inflight > 0);
	let stale = $state(false);
	let staleTimer: ReturnType<typeof setTimeout> | undefined;
	let pending = $state<number | null>(null);
	let pendingTimer: ReturnType<typeof setTimeout> | undefined;
	let menu = $state<HostMenu>();
	let soundDialog = $state<SoundDialog>();
	let soundNote = $state('');
	let sideHeight = $state(0);
	let lastSoundOn: boolean | null = null;

	onMount(() => {
		session.useRole('host');
		local = isLocalHostname(location.hostname);
		mounted = true;
		return () => clearTimeout(pendingTimer);
	});

	const creds = $derived(session.creds);
	// Ignore a view left over from another game (e.g. after "Nytt spel").
	const view = $derived.by(() => {
		const v = session.view;
		return v && v.role === 'host' && v.code === creds?.code ? v : null;
	});

	async function call(event: string, payload?: unknown): Promise<object> {
		return session.call(event, payload);
	}

	async function act(action: Action) {
		if (inflight > 0) return;
		error = null;
		inflight++;
		try {
			await session.call('host:action', action);
		} catch (e) {
			error = errorText(e as ErrorCode);
		} finally {
			inflight--;
		}
	}

	async function remove(playerId: string) {
		if (inflight > 0) return;
		error = null;
		inflight++;
		try {
			await session.call('host:remove', { playerId });
		} catch (e) {
			error = errorText(e as ErrorCode);
		} finally {
			inflight--;
		}
	}

	async function revokeDevices() {
		const res = await session.call<{ secret: string }>('host:revokeDevices');
		const c = session.creds;
		if (c) session.remember({ ...c, secret: res.secret });
	}

	async function adjust(playerId: string, delta: number) {
		await session.call('host:action', { type: 'adjustScore', playerId, delta });
	}

	// Announce sound on/off (the M key, the dialog, another host device).
	$effect(() => {
		const on = view?.sound.on ?? null;
		if (on !== null && lastSoundOn !== null && on !== lastSoundOn)
			soundNote = on ? host.sound.announceOn : host.sound.announceOff;
		lastSoundOn = on;
	});

	// Stale creds / unreachable game: never leave the host on a spinner.
	$effect(() => {
		stale = false;
		clearTimeout(staleTimer);
		if (mounted && creds && !view) staleTimer = setTimeout(() => (stale = true), 5000);
		return () => clearTimeout(staleTimer);
	});

	// On narrow screens the panel is a bottom sheet; controls beside it keep that much room
	// below them when focused, so Tab never parks focus behind the sheet (see the media query).
	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--host-sheet', `${sideHeight}px`);
		return () => root.style.removeProperty('--host-sheet');
	});

	// The network can change mid-party: refresh phone-reachable addresses on reconnect.
	let wasOnline = false;
	$effect(() => {
		const online = session.status === 'online';
		if (online && !wasOnline) lan.refresh();
		wasOnline = online;
	});

	function syncPending() {
		pending = keymap.pending;
		clearTimeout(pendingTimer);
		if (pending !== null) {
			pendingTimer = setTimeout(() => {
				keymap.expire(Date.now());
				pending = keymap.pending;
			}, 1550);
		}
	}

	function onkeydown(e: KeyboardEvent) {
		const v = view;
		if (busy || e.repeat) return;
		if (!v || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
		if (isTypingTarget(e.target) || document.querySelector('dialog[open]')) return;
		// A focused button handles Space/Enter itself; don't also fire the shortcut.
		const t = e.target as HTMLElement | null;
		if (
			e.key === ' ' &&
			t &&
			(t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY')
		)
			return;
		const action = keymap.handle(e.key, v, Date.now());
		syncPending();
		const handled = action !== null || /^[1-9]$/.test(e.key) || e.key === ' ';
		if (handled && (action || pending !== null || e.key === ' ')) e.preventDefault();
		if (action) act(action);
	}
</script>

<svelte:head>
	<title>{host.pageTitle(view?.code)}</title>
</svelte:head>
<svelte:window {onkeydown} />

{#if !mounted}
	<main class="shell"></main>
{:else if session.removed}
	<main class="shell center">
		<h1>{host.revoked}</h1>
		<p><a class="home" href="/">{host.toStart}</a></p>
	</main>
{:else if !creds}
	<main class="shell center">
		<h1>{host.notHost}</h1>
		<p><a class="home" href="/">{host.toStart}</a></p>
	</main>
{:else if !view}
	<main class="shell center">
		<h1 class="mark">Festquiz</h1>
		<p role="status">{host.connecting}</p>
		<ConnectionBadge status={session.status} />
		{#if stale}
			<p>{host.stale} <a class="home" href="/">{host.toStart}</a></p>
		{/if}
	</main>
{:else}
	<div class="shell" class:game={view.phase !== 'lobby'}>
		<header class="bar">
			<h1 class="mark">Festquiz</h1>
			{#if view.phase !== 'lobby'}
				<!-- aria-label is ignored on a plain <p>; the hidden text spells the code out. -->
				<p class="mini">
					<span aria-hidden="true">{view.code}</span><span class="sr-only"
						>{host.codeLabel(view.code)}</span
					>
				</p>
			{/if}
			<div class="grow"></div>
			<ConnectionBadge status={session.status} />
			{#if !view.sound.on}
				<p class="soundoff">{host.sound.chip}</p>
			{/if}
			<Button variant="secondary" onclick={() => menu?.show()}>{host.menu.open}</Button>
		</header>

		<main class="main">
			{#if view.phase === 'lobby'}
				<Lobby
					{view}
					lan={lan.info}
					onchoose={lan.choose}
					onstart={(options) => act({ type: 'start', options })}
					onremove={(id) => remove(id)}
					{busy}
				/>
				<p class="error" aria-live="polite">{error ?? ''}</p>
			{:else}
				<div class="stage">
					<div class="left">
						<BoardGrid
							board={view.board}
							wagerCells={view.wagerCells}
							size="host"
							onSelect={view.phase === 'board'
								? (cell) => act({ type: 'select', cell })
								: undefined}
						/>
						<ScoreRow
							{view}
							onadjust={adjust}
							onremove={(id) => remove(id)}
							oncontrol={(playerId) => act({ type: 'setControl', playerId })}
						/>
					</div>
					<div class="side" bind:clientHeight={sideHeight}>
						<Panel {view} offset={session.offset()} {pending} {error} {busy} onact={act} />
						{#if view.phase === 'finished'}
							<a class="home" href="/">{host.toStart}</a>
						{/if}
					</div>
				</div>
			{/if}
		</main>
	</div>

	<HostMenu
		bind:this={menu}
		base={lan.info.base}
		{local}
		finished={view.phase === 'finished'}
		canEndRound={view.phase === 'board'}
		onendround={() => act({ type: 'endRound' })}
		{call}
		onend={() => act({ type: 'end' })}
		onsound={() => soundDialog?.show()}
		onrevoke={revokeDevices}
	/>
	<SoundDialog bind:this={soundDialog} {view} {local} {call} />
	<p class="sr-only" role="status">{soundNote}</p>
{/if}

<style>
	.shell {
		display: flex;
		flex-direction: column;
		min-block-size: 100dvh;
		padding: var(--space-4) var(--space-5) var(--space-5);
	}

	.shell.center {
		align-items: center;
		justify-content: center;
		gap: var(--space-4);
		text-align: center;
	}

	.bar {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		margin-block-end: var(--space-5);
	}

	.grow {
		flex: 1;
	}

	.mark {
		margin: 0;
		font-size: var(--text-xl);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.soundoff {
		margin: 0;
		padding: 0.15em 0.7em;
		border: 2px solid var(--color-bad);
		border-radius: var(--radius-pill);
		font-weight: 700;
		white-space: nowrap;
	}

	.mini {
		margin: 0;
		padding: 0.1em 0.6em;
		border: 1px solid var(--color-line);
		border-radius: var(--radius-pill);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 800;
		letter-spacing: 0.2em;
	}

	.main {
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	.stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(20rem, 24rem);
		gap: var(--space-5);
		flex: 1;
		align-items: start;
	}

	.left {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-self: stretch;
	}

	/* Large screens: let the board use the height instead of leaving it empty */
	@media (min-width: 52.01rem) {
		.stage {
			min-block-size: calc(100dvh - 7.5rem);
		}

		.left :global(.board) {
			max-block-size: 52rem;
		}
	}

	.side {
		position: sticky;
		inset-block-start: var(--space-4);
		display: grid;
		gap: var(--space-3);
	}

	.home {
		color: var(--color-ice);
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
	}

	.error {
		margin: var(--space-3) 0 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	@media (max-width: 52rem) {
		.shell {
			padding: var(--space-3) var(--space-3) 0;
		}

		.shell.game {
			padding-inline: var(--space-2);
		}

		.stage {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-3);
		}

		/* Controls outside the sheet scroll clear of it when they take focus (WCAG 2.4.11).
		   Only those: room on the page itself would scroll it each time the panel takes focus. */
		.left :global(:is(a, button, input, [tabindex])) {
			scroll-margin-block-end: var(--host-sheet, 0px);
		}

		/* Bottom sheet: the panel sticks to the bottom edge of the viewport */
		.side {
			position: sticky;
			inset-block: auto 0;
			z-index: 5;
			margin-inline: calc(var(--space-2) * -1);
			filter: drop-shadow(0 -0.5rem 1rem rgb(0 0 0 / 0.5));
		}

		.bar {
			flex-wrap: wrap;
			gap: var(--space-2);
			margin-block-end: var(--space-3);
		}

		.mark {
			font-size: var(--text-lg);
		}

		.side :global(.panel) {
			max-block-size: 58dvh;
			overflow-y: auto;
		}
	}
</style>
