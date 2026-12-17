<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession, type Session } from '$lib/client/session.svelte.ts';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { saveBank, startBoardGame } from '$lib/client/startGame.ts';
	import { boardIssues, isStartable } from '$lib/bank/ops.ts';
	import { issueText } from '$lib/bank/issueText.ts';
	import type { SavedBoard } from '$lib/bank/types.ts';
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
	let client = $state<BankClient>();
	let pendingBoard = $state<string | null>(null);

	onMount(() => {
		local = isLocalHostname(location.hostname);
		s = getSession();
		s.useRole(local ? 'host' : 'player');
		if (local) {
			client = getBankClient();
			void client.open();
		}
		mounted = true;
	});

	const resumable = $derived(
		s && s.creds?.role === 'host' && s.view?.role === 'host' && s.view.code === s.creds.code
			? s.view
			: null
	);

	let confirm = $state<Confirm>();
	let confirmQuit = $state<Confirm>();
	let closed = $state(false);
	let doneEl = $state<HTMLElement>();

	async function quit() {
		if (!s || creating) return;
		error = null;
		try {
			await s.call('app:quit');
			closed = true;
			await tick();
			doneEl?.focus();
		} catch (e) {
			error = errorText(e as ErrorCode);
		}
	}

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

	const data = $derived(client?.bank ?? null);
	const boards = $derived(data ? [...data.boards].sort((x, y) => y.updatedAt - x.updatedAt) : []);
	const anyStartable = $derived(!!data && boards.some((b) => isStartable(data, b)));

	function status(b: SavedBoard): { ok: boolean; text: string } {
		if (!data) return { ok: false, text: '' };
		if (isStartable(data, b)) return { ok: true, text: host.start.ready };
		const first = boardIssues(data, b)[0];
		return { ok: false, text: first ? issueText(data, first) : '' };
	}

	function askStart(id: string) {
		if (creating) return;
		pendingBoard = id;
		if (resumable) {
			confirm?.show();
		} else void begin(id);
	}

	async function begin(id: string | null = pendingBoard) {
		if (!s || !id || creating) return;
		creating = true;
		error = null;
		try {
			await startBoardGame(s, id, () => saveBank(client));
			await goto('/host');
		} catch (e) {
			error = errorText(e as ErrorCode);
			creating = false;
		}
	}

	async function newBoard() {
		if (!client || creating) return;
		creating = true;
		error = null;
		try {
			const b = await client.createBoard();
			await goto(`/bank/brade/${b.id}`);
		} catch {
			error = host.start.createFailed;
			creating = false;
		}
	}
</script>

<svelte:head><title>Festquiz</title></svelte:head>

<main class:local={mounted && local}>
	{#if !mounted}
		<h1>Festquiz</h1>
	{:else if local && closed}
		<h1>{host.start.title}</h1>
		<p class="lede" tabindex="-1" bind:this={doneEl}>{host.start.quitDone}</p>
	{:else if local}
		<h1>{host.start.title}</h1>
		<p class="lede">{host.start.lede}</p>
		{#if resumable}
			<div class="actions">
				<Button size="lg" onclick={() => goto('/host')}>{host.start.resume}</Button>
				<p class="meta">{host.start.resumeHint(resumable.code)}</p>
			</div>
		{/if}

		<section class="boards" aria-labelledby="boards-h">
			<h2 id="boards-h">{host.start.boardsTitle}</h2>
			{#if client?.access === 'error'}
				<p class="meta" role="status">{host.start.boardsError}</p>
			{:else if !data}
				<p class="meta" role="status">{host.start.boardsLoading}</p>
			{:else}
				{#if !anyStartable}
					<div class="empty">
						<h3>{host.start.noBoardsTitle}</h3>
						<p>{host.start.noBoards}</p>
						<Button
							aria-disabled={creating ? 'true' : undefined}
							onclick={() => !creating && goto('/bank?flik=braden')}
							>{host.start.noBoardsAction}</Button
						>
					</div>
				{/if}
				{#if boards.length}
					<ul class="board-list">
						{#each boards as b (b.id)}
							{@const name = b.name.trim() || host.start.unnamedBoard}
							{@const st = status(b)}
							<li class="board">
								<div class="info">
									<h3>{name}</h3>
									<p class="meta">{host.start.boardMeta(b.round1.length)}</p>
									<p class="state" class:ok={st.ok} id="st-{b.id}">{st.text}</p>
								</div>
								<Button
									size="lg"
									disabled={!st.ok}
									aria-disabled={creating ? 'true' : undefined}
									aria-describedby="st-{b.id}"
									aria-label={host.start.startLabel(name)}
									onclick={() => askStart(b.id)}
									>{creating && pendingBoard === b.id
										? host.start.starting
										: host.start.start}</Button
								>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</section>

		<nav class="links" aria-label={host.start.links}>
			<a href="/bank">{host.start.bank}</a>
			<button
				type="button"
				class="linklike"
				disabled={!client}
				aria-disabled={creating ? 'true' : undefined}
				onclick={newBoard}>{host.start.newBoard}</button
			>
			<a href="/installningar">{host.start.settings}</a>
			<a href="/hjalp">{host.start.help}</a>
		</nav>
		{#if others.length}
			<section class="others" aria-labelledby="others-h">
				<h2 id="others-h">{host.start.others}</h2>
				<ul>
					{#each others as g (g.code)}
						<li>
							<Button
								variant="secondary"
								aria-disabled={creating ? 'true' : undefined}
								onclick={() => reclaim(g.code)}>{host.start.reclaim(g.code)}</Button
							>
							<span class="meta">{host.start.gameMeta(g.players, g.phase)}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<div class="quit">
			<Button
				variant="secondary"
				aria-disabled={creating ? 'true' : undefined}
				onclick={() => !creating && confirmQuit?.show()}>{host.start.quit}</Button
			>
		</div>
		<p class="error" aria-live="polite">{error ?? ''}</p>
		<Confirm
			bind:this={confirmQuit}
			title={host.start.quit}
			text={host.start.quitConfirm}
			confirmLabel={host.menu.confirmYes}
			onconfirm={quit}
		/>
		<Confirm
			bind:this={confirm}
			title={host.start.newGame}
			text={host.start.newConfirm}
			confirmLabel={host.menu.confirmYes}
			onconfirm={() => begin()}
		/>
	{:else}
		<h1 class="join-title">{player.join.title}</h1>
		<JoinForm onjoined={(code) => goto(`/${code}`)} />
		<p class="helplink"><a href="/hjalp">{host.start.help}</a></p>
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

	/* The host start page is a list, so it starts at the top and is a little wider. */
	main.local {
		align-content: start;
		max-inline-size: 48rem;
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

	.boards {
		display: grid;
		gap: var(--space-3);
		inline-size: 100%;
	}

	.boards h2 {
		margin: 0;
		font-size: var(--text-xl);
	}

	.board-list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.board {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3) var(--space-4);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.info {
		display: grid;
		gap: var(--space-1);
		flex: 1 1 14rem;
		min-inline-size: 0;
	}

	.info h3 {
		margin: 0;
		font-size: var(--text-xl);
		overflow-wrap: anywhere;
	}

	.info .meta {
		margin: 0;
		font-size: var(--text-sm);
	}

	.state {
		margin: 0;
		color: var(--color-wait);
		font-weight: 650;
	}

	.state.ok {
		color: var(--color-ok);
	}

	.empty {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-5);
		border: 2px dashed var(--color-unlit-edge);
		border-radius: var(--radius-l);
	}

	.empty h3,
	.empty p {
		margin: 0;
	}

	.empty p {
		color: var(--color-dust);
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
	}

	.links a,
	.linklike {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-tungsten);
		font: inherit;
		font-weight: 650;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}

	.linklike:disabled,
	.linklike[aria-disabled='true'] {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.links a:focus-visible,
	.linklike:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 3px;
	}

	.helplink a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		color: var(--color-dust);
		font-weight: 650;
		text-underline-offset: 0.2em;
	}

	.quit {
		margin-block-start: var(--space-4);
	}

	/* Focus lands on the closing message only to announce it; it is not a control. */
	.lede[tabindex='-1']:focus {
		outline: none;
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}
</style>
