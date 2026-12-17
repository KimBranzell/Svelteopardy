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

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}
</style>
