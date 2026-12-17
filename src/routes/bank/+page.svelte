<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient, type Kind } from '$lib/client/bank.svelte.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import {
		boardIssues,
		isPlayableCategory,
		isStartable,
		readyClues,
		searchCategories,
		searchFinals,
		usage
	} from '$lib/bank/ops.ts';
	import { lastPlayedText } from '$lib/bank/relative.ts';
	import type { BankCategory, BoardIssue, SavedBoard } from '$lib/bank/types.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import SaveStatus from '$lib/bank-ui/SaveStatus.svelte';
	import Confirm from '$lib/host/Confirm.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { bank as t } from '$lib/strings.ts';

	const TABS = [
		{ key: 'kategorier', label: t.page.tabCategories },
		{ key: 'finaler', label: t.page.tabFinals },
		{ key: 'braden', label: t.page.tabBoards }
	] as const;
	type TabKey = (typeof TABS)[number]['key'];

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();
	let query = $state('');
	let busy = $state(false);
	let error = $state('');
	let announce = $state('');
	let searchNote = $state('');
	let panel = $state<HTMLElement>();
	let tabEls: HTMLButtonElement[] = [];
	let confirm = $state<Confirm>();
	let target = $state<{ kind: Kind; id: string; name: string; used: number } | null>(null);

	onMount(() => {
		session = getSession();
		client = getBankClient();
		void client.open();
	});

	const tab = $derived<TabKey>(
		(TABS.find((x) => x.key === $page.url.searchParams.get('flik'))?.key ?? 'kategorier') as TabKey
	);
	const data = $derived(client?.bank ?? null);
	const q = $derived(query.trim());

	const categories = $derived(data ? searchCategories(data.categories, query) : []);
	const finals = $derived(data ? searchFinals(data.finals, query) : []);
	const boards = $derived(data ? [...data.boards].sort((a, b) => b.updatedAt - a.updatedAt) : []);
	const counts = $derived({
		kategorier: data?.categories.length ?? 0,
		finaler: data?.finals.length ?? 0,
		braden: data?.boards.length ?? 0
	});
	const now = $derived(data ? Date.now() : 0);
	const showSearch = $derived(tab !== 'braden');

	function selectTab(key: TabKey, focus = false) {
		const url = new URL($page.url);
		url.searchParams.set('flik', key);
		void goto(url, { replaceState: true, keepFocus: true, noScroll: true });
		if (focus) tabEls[TABS.findIndex((x) => x.key === key)]?.focus();
	}

	function onTabKey(e: KeyboardEvent, i: number) {
		let next = i;
		if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
		else if (e.key === 'ArrowLeft') next = (i - 1 + TABS.length) % TABS.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = TABS.length - 1;
		else return;
		e.preventDefault();
		selectTab(TABS[next]!.key, true);
	}

	async function create(kind: Kind) {
		if (!client || busy) return;
		busy = true;
		error = '';
		try {
			if (kind === 'category') {
				const c = await client.createCategory();
				await goto(`/bank/kategori/${c.id}`);
			} else if (kind === 'final') {
				const f = await client.createFinal();
				await goto(`/bank/final/${f.id}`);
			} else {
				const b = await client.createBoard();
				await goto(`/bank/brade/${b.id}`);
			}
		} catch {
			error = t.page.actionFailed;
		} finally {
			busy = false;
		}
	}

	async function duplicate(c: BankCategory) {
		if (!client) return;
		error = '';
		try {
			await client.duplicateCategory(c.id);
			void say(t.page.duplicated(c.name || t.page.unnamedCategory));
		} catch {
			error = t.page.actionFailed;
		}
	}

	async function say(msg: string) {
		announce = '';
		await tick();
		announce = msg;
	}

	async function askRemove(kind: Kind, id: string, name: string) {
		if (!data) return;
		const used = kind === 'board' ? 0 : usage(data, id);
		target = { kind, id, name, used };
		// Let the dialog's title and text props update before it opens and is named.
		await tick();
		confirm?.show();
	}

	async function doRemove() {
		if (!client || !target) return;
		const { kind, id, name } = target;
		error = '';
		try {
			await client.remove(kind, id);
			void say(t.page.removed(name));
			await tick();
			panel?.focus();
		} catch {
			error = t.page.actionFailed;
		}
	}

	const confirmText = $derived(
		!target
			? ''
			: target.kind === 'category'
				? t.page.removeCategoryText(target.used)
				: target.kind === 'final'
					? t.page.removeFinalText(target.used)
					: t.page.removeBoardText
	);

	function issueText(b: SavedBoard, i: BoardIssue): string {
		const catName = (id: string) => data?.categories.find((c) => c.id === id)?.name ?? '';
		switch (i.kind) {
			case 'name':
				return t.issue.name;
			case 'emptySlot':
				return t.issue.emptySlot(i.round, i.slot);
			case 'missing':
				return t.issue.missing(i.round, i.slot);
			case 'incomplete':
				return t.issue.incomplete(i.round, i.slot, catName(i.categoryId));
			case 'duplicate':
				return t.issue.duplicate(catName(i.categoryId));
			case 'finalMissing':
				return t.issue.finalMissing;
			case 'finalIncomplete':
				return t.issue.finalIncomplete;
		}
	}

	function boardStatus(b: SavedBoard): { ok: boolean; issue: string } {
		if (!data) return { ok: false, issue: '' };
		if (isStartable(data, b)) return { ok: true, issue: '' };
		const first = boardIssues(data, b)[0];
		return { ok: false, issue: first ? issueText(b, first) : '' };
	}

	function completeness(c: BankCategory): string {
		if (isPlayableCategory(c)) return t.page.ready;
		const n = readyClues(c);
		return n === 5 ? t.page.needsName : t.page.clueProgress(n);
	}

	// Announce the result count shortly after typing stops.
	$effect(() => {
		const n = tab === 'kategorier' ? categories.length : tab === 'finaler' ? finals.length : 0;
		if (!q || tab === 'braden') {
			searchNote = '';
			return;
		}
		const id = setTimeout(() => (searchNote = t.page.resultCount(n)), 400);
		return () => clearTimeout(id);
	});

	const noteText = $derived.by(() => {
		const n = client?.note;
		if (!n) return '';
		if (n.kind === 'fromBackup') return t.note.fromBackup;
		if (n.kind === 'resetCorrupt') return t.note.resetCorrupt(n.movedTo);
		return t.note.droppedItems(n.count ?? 0);
	});
</script>

<svelte:head>
	<title>{t.page.title} · Festquiz</title>
</svelte:head>

<main>
	<header class="top">
		<a class="link" href="/">← {t.page.back}</a>
		<a class="link" href="/installningar">{t.page.settings}</a>
	</header>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && data}
			<div class="title-row">
				<h1>{t.page.title}</h1>
				<SaveStatus state={client.save} />
			</div>

			<div role="status">
				{#if noteText}
					<div class="note">
						<p>{noteText}</p>
						<Button variant="secondary" onclick={() => client?.dismissNote()}
							>{t.page.dismiss}</Button
						>
					</div>
				{/if}
			</div>

			<div class="tabs" role="tablist" aria-label={t.page.tabsLabel}>
				{#each TABS as x, i (x.key)}
					<button
						bind:this={tabEls[i]}
						type="button"
						role="tab"
						id="tab-{x.key}"
						aria-selected={tab === x.key}
						aria-controls="panel"
						tabindex={tab === x.key ? 0 : -1}
						onclick={() => selectTab(x.key)}
						onkeydown={(e) => onTabKey(e, i)}
					>
						{x.label}
						<span class="count">{counts[x.key]}</span>
					</button>
				{/each}
			</div>

			<div class="tools">
				{#if showSearch}
					<div class="search">
						<label for="q">{t.page.search}</label>
						<div class="field">
							<input
								id="q"
								type="search"
								bind:value={query}
								autocomplete="off"
								placeholder={t.page.searchHint}
							/>
						</div>
					</div>
				{/if}
				{#if tab === 'kategorier'}
					<Button disabled={busy} onclick={() => create('category')}
						>{busy ? t.page.creating : t.page.newCategory}</Button
					>
				{:else if tab === 'finaler'}
					<Button disabled={busy} onclick={() => create('final')}
						>{busy ? t.page.creating : t.page.newFinal}</Button
					>
				{:else}
					<Button disabled={busy} onclick={() => create('board')}
						>{busy ? t.page.creating : t.page.newBoard}</Button
					>
				{/if}
			</div>

			<p class="error" role="alert">{error}</p>
			<p class="sr-only" role="status">{announce}</p>
			<p class="sr-only" role="status">{searchNote}</p>

			<div id="panel" role="tabpanel" aria-labelledby="tab-{tab}" tabindex="-1" bind:this={panel}>
				{#if tab === 'kategorier'}
					{#if categories.length === 0}
						{@render empty(counts.kategorier === 0 ? t.page.emptyCategories : null)}
					{:else}
						<ul class="cards">
							{#each categories as c (c.id)}
								{@const name = c.name.trim() || t.page.unnamedCategory}
								{@const ok = isPlayableCategory(c)}
								<li class="card">
									<h2>{name}</h2>
									<p class="meta">
										<span class="chip" class:ok class:warn={!ok}>{completeness(c)}</span>
										<span>{t.page.lastPlayed(lastPlayedText(c.lastPlayedAt, now))}</span>
									</p>
									<div class="actions">
										<a
											class="btn-link"
											href="/bank/kategori/{c.id}"
											aria-label={t.page.editLabel(name)}>{t.page.edit}</a
										>
										<Button
											variant="secondary"
											aria-label={t.page.duplicateLabel(name)}
											onclick={() => duplicate(c)}>{t.page.duplicate}</Button
										>
										<Button
											variant="danger"
											aria-label={t.page.removeLabel(name)}
											onclick={() => askRemove('category', c.id, name)}>{t.page.remove}</Button
										>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				{:else if tab === 'finaler'}
					{#if finals.length === 0}
						{@render empty(counts.finaler === 0 ? t.page.emptyFinals : null)}
					{:else}
						<ul class="cards">
							{#each finals as f (f.id)}
								{@const name = f.category.trim() || t.page.unnamedFinal}
								<li class="card">
									<h2>{name}</h2>
									<p class="preview">{f.question.trim() || t.page.noQuestion}</p>
									<div class="actions">
										<a
											class="btn-link"
											href="/bank/final/{f.id}"
											aria-label={t.page.editLabel(name)}>{t.page.edit}</a
										>
										<Button
											variant="danger"
											aria-label={t.page.removeLabel(name)}
											onclick={() => askRemove('final', f.id, name)}>{t.page.remove}</Button
										>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				{:else if boards.length === 0}
					{@render empty(t.page.emptyBoards)}
				{:else}
					<ul class="cards">
						{#each boards as b (b.id)}
							{@const name = b.name.trim() || t.page.unnamedBoard}
							{@const st = boardStatus(b)}
							<li class="card">
								<h2>{name}</h2>
								<p class="meta">
									<span>{t.page.boardCategories(b.round1.length)}</span>
									{#if b.round2}<span class="chip">{t.page.round2}</span>{/if}
									{#if b.finalId}<span class="chip">{t.page.final}</span>{/if}
								</p>
								<p class="status">
									<span class="chip" class:ok={st.ok} class:warn={!st.ok}
										>{st.ok ? t.page.startable : t.page.needsFixing}</span
									>
									{#if st.issue}<span class="issue">{st.issue}</span>{/if}
								</p>
								<div class="actions">
									<a class="btn-link" href="/bank/brade/{b.id}" aria-label={t.page.editLabel(name)}
										>{t.page.edit}</a
									>
									<Button
										variant="danger"
										aria-label={t.page.removeLabel(name)}
										onclick={() => askRemove('board', b.id, name)}>{t.page.remove}</Button
									>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<Confirm
				bind:this={confirm}
				title={target ? t.page.removeTitle(target.name) : ''}
				text={confirmText}
				confirmLabel={t.page.remove}
				onconfirm={doRemove}
			/>
		{/if}
	</AdminGate>
</main>

{#snippet empty(text: string | null)}
	<div class="empty">
		{#if text}
			<p>{text}</p>
		{:else}
			<p>{t.page.noResults(q)}</p>
			<Button variant="secondary" onclick={() => (query = '')}>{t.page.clearSearch}</Button>
		{/if}
	</div>
{/snippet}

<style>
	main {
		display: grid;
		align-content: start;
		gap: var(--space-4);
		max-inline-size: 64rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-5) var(--space-5) var(--space-8);
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.link,
	.btn-link {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		color: var(--color-dust);
		font-weight: 650;
		text-underline-offset: 0.2em;
	}

	.link:hover,
	.btn-link:hover {
		color: var(--color-tungsten);
	}

	.title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h1 {
		margin: 0;
		font-size: clamp(3rem, 10vw, 5.5rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.note {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-wait);
		border-radius: var(--radius-m);
		background: rgb(255 197 102 / 0.08);
	}

	.note p {
		margin: 0;
		flex: 1 1 18rem;
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		border-block-end: 1px solid var(--color-line);
	}

	[role='tab'] {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: var(--target-min);
		margin: 0;
		padding: var(--space-2) var(--space-4);
		border: 0;
		border-block-end: 4px solid transparent;
		background: transparent;
		color: var(--color-dust);
		font: inherit;
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		cursor: pointer;
	}

	[role='tab'][aria-selected='true'] {
		border-block-end-color: var(--color-rose);
		color: var(--color-tungsten);
		text-shadow: var(--glow-text-soft);
	}

	[role='tab']:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -3px;
	}

	.count {
		min-inline-size: 1.8em;
		padding: 0 0.5em;
		border-radius: var(--radius-pill);
		background: rgb(255 233 207 / 0.12);
		font-family: var(--font-body);
		font-size: var(--text-sm);
		font-weight: 650;
		letter-spacing: 0;
		text-align: center;
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.search {
		display: grid;
		gap: var(--space-1);
		flex: 1 1 18rem;
		max-inline-size: 28rem;
	}

	.search label {
		color: var(--color-dust);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	input {
		inline-size: 100%;
		min-block-size: var(--target-min);
		padding: 0.5em 0.9em;
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
	}

	input::placeholder {
		color: var(--color-faint);
	}

	input:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	#panel:focus {
		outline: none;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr));
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card {
		display: grid;
		align-content: start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.card h2 {
		margin: 0;
		font-size: var(--text-xl);
		overflow-wrap: anywhere;
	}

	.meta,
	.status,
	.preview {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.preview {
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: var(--text-md);
	}

	.issue {
		flex: 1 1 100%;
	}

	.chip {
		padding: 0.15em 0.7em;
		border: 1px solid currentColor;
		border-radius: var(--radius-pill);
		font-weight: 650;
		white-space: nowrap;
	}

	.chip.ok {
		color: var(--color-ok);
	}

	.chip.warn {
		color: var(--color-wait);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-block-start: auto;
	}

	.btn-link {
		justify-content: center;
		padding: 0.55em 1.15em;
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-curtain-raised);
		color: var(--color-tungsten);
		text-decoration: none;
	}

	.btn-link:hover {
		border-color: var(--color-tungsten);
	}

	.empty {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-5);
		border: 2px dashed var(--color-unlit-edge);
		border-radius: var(--radius-l);
	}

	.empty p {
		margin: 0;
		font-size: var(--text-lg);
		color: var(--color-dust);
	}
</style>
