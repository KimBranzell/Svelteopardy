<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession, type Session } from '$lib/client/session.svelte.ts';
	import { isLocalHostname } from '$lib/client/lan.ts';
	import { errorText, host, player } from '$lib/strings.ts';
	import Button from '$lib/ui/Button.svelte';
	import Confirm from '$lib/host/Confirm.svelte';
	import JoinForm from '$lib/player/JoinForm.svelte';

	let mounted = $state(false);
	let local = $state(false);
	let creating = $state(false);
	let error = $state<string | null>(null);
	let s = $state<Session | null>(null);

	onMount(() => {
		local = isLocalHostname(location.hostname);
		s = getSession();
		s.useRole(local ? 'host' : 'player');
		mounted = true;
	});

	const resumable = $derived(
		s && s.creds?.role === 'host' && s.view?.role === 'host' && s.view.code === s.creds.code
			? s.view
			: null
	);

	let confirm = $state<Confirm>();

	// Loopback only: live games this browser has no credentials for (another browser,
	// cleared storage). The server refuses host:list from anywhere else.
	interface LiveGameInfo {
		code: string;
		phase: string;
		players: number;
	}
	let games = $state<LiveGameInfo[]>([]);
	const others = $derived(games.filter((g) => g.code !== s?.creds?.code));

	$effect(() => {
		if (!s || !local || s.status !== 'online') return;
		s.call<{ games: LiveGameInfo[] }>('host:list').then(
			(res) => (games = res.games),
			() => (games = [])
		);
	});

	async function reclaim(code: string) {
		if (!s || creating) return;
		creating = true;
		error = null;
		try {
			const res = await s.call<{ code: string; secret: string }>('host:reclaim', { code });
			s.remember({ code: res.code, role: 'host', secret: res.secret });
			await goto('/host');
		} catch (e) {
			error = errorText(e as ErrorCode);
			creating = false;
		}
	}

	async function newGame() {
		if (!s || creating) return;
		creating = true;
		error = null;
		try {
			const res = await s.call<{ code: string; secret: string }>('host:create');
			s.remember({ code: res.code, role: 'host', secret: res.secret });
			await goto('/host');
		} catch (e) {
			error = errorText(e as ErrorCode);
			creating = false;
		}
	}
</script>

<svelte:head><title>Festquiz</title></svelte:head>

<main>
	{#if !mounted}
		<h1>Festquiz</h1>
	{:else if local}
		<h1>{host.start.title}</h1>
		<p class="lede">{host.start.lede}</p>
		<div class="actions">
			{#if resumable}
				<Button size="lg" onclick={() => goto('/host')}>{host.start.resume}</Button>
				<p class="meta">{host.start.resumeHint(resumable.code)}</p>
				<Button size="lg" variant="secondary" disabled={creating} onclick={() => confirm?.show()}
					>{host.start.newGame}</Button
				>
			{:else}
				<Button size="lg" disabled={creating} onclick={newGame}>
					{creating ? host.start.creating : host.start.newGame}
				</Button>
			{/if}
		</div>
		{#if others.length}
			<section class="others" aria-labelledby="others-h">
				<h2 id="others-h">{host.start.others}</h2>
				<ul>
					{#each others as g (g.code)}
						<li>
							<Button variant="secondary" disabled={creating} onclick={() => reclaim(g.code)}
								>{host.start.reclaim(g.code)}</Button
							>
							<span class="meta">{host.start.gameMeta(g.players, g.phase)}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<p class="error" aria-live="polite">{error ?? ''}</p>
		<Confirm
			bind:this={confirm}
			title={host.start.newGame}
			text={host.start.newConfirm}
			confirmLabel={host.menu.confirmYes}
			onconfirm={newGame}
		/>
	{:else}
		<h1 class="join-title">{player.join.title}</h1>
		<JoinForm onjoined={(code) => goto(`/${code}`)} />
	{/if}
</main>

<style>
	main {
		display: grid;
		align-content: center;
		justify-items: start;
		gap: var(--space-4);
		max-inline-size: 44rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-6) var(--space-5);
	}

	h1 {
		margin: 0;
		font-size: clamp(4rem, 16vw, 9rem);
		line-height: 0.88;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.join-title {
		font-size: var(--text-3xl);
	}

	.lede {
		margin: 0;
		max-inline-size: 34rem;
		font-size: var(--text-lg);
		color: var(--color-dust);
	}

	.actions {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
	}

	.meta {
		margin: calc(var(--space-2) * -1) 0 0;
		color: var(--color-dust);
	}

	.others {
		display: grid;
		gap: var(--space-3);
	}

	.others h2 {
		margin: 0;
		font-size: var(--text-lg);
		color: var(--color-dust);
	}

	.others ul {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.others li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.others .meta {
		margin: 0;
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}
</style>
