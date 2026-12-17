<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { isLocalHostname } from '$lib/client/lan.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { boardIssues, fillRest, isPlayableFinal, isStartable } from '$lib/bank/ops.ts';
	import { issueText } from '$lib/bank/issueText.ts';
	import { ANSWER_MAX, MAX_SLOTS, MIN_SLOTS, NAME_MAX, QUESTION_MAX } from '$lib/bank/limits.ts';
	import type { BankCategory, BankFinal, BoardIssue, SavedBoard } from '$lib/bank/types.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import BoardEditorGrid from '$lib/bank-ui/BoardEditorGrid.svelte';
	import CategoryPicker from '$lib/bank-ui/CategoryPicker.svelte';
	import CharCount from '$lib/bank-ui/CharCount.svelte';
	import ClueDialog from '$lib/bank-ui/ClueDialog.svelte';
	import EditorHeader from '$lib/bank-ui/EditorHeader.svelte';
	import EditorNotFound from '$lib/bank-ui/EditorNotFound.svelte';
	import FinalPicker from '$lib/bank-ui/FinalPicker.svelte';
	import '$lib/bank-ui/editor.css';
	import { ROUND1_VALUES, ROUND2_VALUES } from '$lib/game/constants.ts';
	import type { ErrorCode } from '$lib/game/types.ts';
	import Confirm from '$lib/host/Confirm.svelte';
	import { bank as t, errorText } from '$lib/strings.ts';
	import Button from '$lib/ui/Button.svelte';
	import { uid } from '$lib/ui/uid.ts';

	type Round = 1 | 2;
	const uidBase = uid('board');

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();
	let local = $state(false);
	let root = $state<HTMLElement>();
	let dialog = $state<ClueDialog>();
	let picker = $state<CategoryPicker>();
	let finalPicker = $state<FinalPicker>();
	let confirm = $state<Confirm>();
	let clueRef = $state<{ round: Round; slot: number; row: number } | null>(null);
	let pickRef = $state<{ round: Round; slot: number } | null>(null);
	let pending = $state<{ text: string; run: () => void }>({ text: '', run: () => {} });
	let announce = $state('');
	let error = $state('');
	let starting = $state(false);

	onMount(() => {
		local = isLocalHostname(location.hostname);
		session = getSession();
		client = getBankClient();
		void client.open();
	});
	onDestroy(() => {
		client?.focus(null);
		void client?.flush();
	});

	const id = $derived($page.params.id ?? '');
	const data = $derived(client?.bank ?? null);
	const board = $derived(data?.boards.find((b) => b.id === id) ?? null);
	const issues = $derived(data && board ? boardIssues(data, board) : []);
	const startable = $derived(data && board ? isStartable(data, board) : false);
	const final = $derived(
		data && board?.finalId ? (data.finals.find((f) => f.id === board.finalId) ?? null) : null
	);
	const taken = $derived(
		new Set([...(board?.round1 ?? []), ...(board?.round2 ?? [])].filter((x) => x !== null))
	);
	const clueCategory = $derived(
		clueRef && data
			? (data.categories.find(
					(c) => c.id === (clueRef!.round === 1 ? board?.round1 : board?.round2)?.[clueRef!.slot]
				) ?? null)
			: null
	);
	const title = $derived(board?.name.trim() || t.page.unnamedBoard);

	// Always edit the freshest copy; async steps (creating a category) may span edits.
	function current(): SavedBoard | null {
		return client?.bank?.boards.find((b) => b.id === id) ?? null;
	}
	function update(changes: Partial<SavedBoard>) {
		const b = current();
		if (b) client?.editBoard({ ...b, ...changes });
	}
	// Messages raised in the same tick (an action plus a startability change) are read together.
	let queued: string[] = [];
	let flushing = false;
	function say(msg: string) {
		queued.push(msg);
		if (flushing) return;
		flushing = true;
		setTimeout(async () => {
			const text = queued.join(' ');
			queued = [];
			flushing = false;
			announce = '';
			await tick();
			announce = text;
		}, 0);
	}
	const slotEl = (round: Round, slot: number) =>
		root?.querySelector<HTMLElement>(`[data-slot="${round}-${slot}"]`) ?? null;

	// Announce when the board becomes (or stops being) startable.
	let wasStartable: boolean | null = null;
	$effect(() => {
		if (!board) return;
		const now = startable;
		if (wasStartable !== null && wasStartable !== now)
			say(now ? t.board.nowReady : t.board.notReady);
		wasStartable = now;
	});

	// --- slots -------------------------------------------------------------

	function setSlot(round: Round, slot: number, cid: string | null) {
		const b = current();
		if (!b) return;
		const list = (round === 1 ? b.round1 : (b.round2 ?? [])).map((x, i) => (i === slot ? cid : x));
		update(round === 1 ? { round1: list } : { round2: list });
	}

	async function askPick(round: Round, slot: number) {
		pickRef = { round, slot };
		await tick();
		picker?.show();
	}
	async function picked(cid: string) {
		if (!pickRef) return;
		const { round, slot } = pickRef;
		setSlot(round, slot, cid);
		await tick();
		// The opener may be gone (an empty slot turned into a column): land on the new column.
		slotEl(round, slot)?.querySelector<HTMLElement>('.tile')?.focus();
		say(t.board.slotFilled);
	}

	async function removeSlot(round: Round, slot: number) {
		setSlot(round, slot, null);
		await tick();
		slotEl(round, slot)?.querySelector<HTMLElement>('[data-primary]')?.focus();
		say(t.board.slotRemoved);
	}

	async function createHere(round: Round, slot: number) {
		if (!client) return;
		error = '';
		try {
			const c = await client.createCategory();
			setSlot(round, slot, c.id);
			await tick();
			slotEl(round, slot)?.querySelector<HTMLElement>('input')?.focus();
			say(t.board.created);
		} catch {
			error = t.board.createFailed;
		}
	}

	function editCategory(c: BankCategory) {
		client?.editCategory(c);
	}
	const focusField = (cid: string, f: string | null) =>
		client?.focus(f ? cid : null, f ?? undefined);

	async function openClue(round: Round, slot: number, row: number) {
		clueRef = { round, slot, row };
		await tick();
		dialog?.show();
	}
	function clueClosed() {
		client?.focus(null);
		if (!clueRef) return;
		slotEl(clueRef.round, clueRef.slot)
			?.querySelectorAll<HTMLElement>('.tile')
			[clueRef.row]?.focus();
	}

	// --- board-level controls ----------------------------------------------

	async function ask(text: string, run: () => void) {
		pending = { text, run };
		await tick();
		confirm?.show();
	}

	function setCount(n: number) {
		const b = current();
		if (!b || n === b.round1.length) return;
		const resize = (list: (string | null)[]) =>
			n > list.length ? [...list, ...Array<null>(n - list.length).fill(null)] : list.slice(0, n);
		const apply = () => {
			const cur = current();
			if (!cur) return;
			update({ round1: resize(cur.round1), round2: cur.round2 && resize(cur.round2) });
			say(t.board.columnsCount(n));
		};
		const dropped = [...b.round1.slice(n), ...(b.round2?.slice(n) ?? [])].filter((x) => x !== null);
		if (dropped.length === 0) return apply();
		void ask(t.board.confirmShrink(dropped.length), apply);
	}

	function toggleRound2() {
		const b = current();
		if (!b) return;
		if (!b.round2) {
			update({ round2: Array<null>(b.round1.length).fill(null) });
			void tick().then(() => {
				root?.querySelector<HTMLElement>(`#${uidBase}-r2`)?.focus();
				say(t.board.round2Added);
			});
			return;
		}
		const remove = () => {
			update({ round2: null });
			void tick().then(() => {
				root?.querySelector<HTMLElement>('[data-add-round]')?.focus();
				say(t.board.round2Removed);
			});
		};
		if (b.round2.some((x) => x !== null)) void ask(t.board.confirmRound2, remove);
		else remove();
	}

	function doFill() {
		const b = current();
		if (!b || !data) return;
		const count = (x: SavedBoard) =>
			[...x.round1, ...(x.round2 ?? [])].filter((s) => s !== null).length;
		const next = fillRest(data, b);
		const added = count(next) - count(b);
		if (added > 0) update({ round1: next.round1, round2: next.round2 });
		const slots = b.round1.length + (b.round2?.length ?? 0);
		say(
			added === 0
				? t.board.nothingToFill
				: count(next) < slots
					? t.board.fillPartial(added)
					: t.board.filled(added)
		);
	}

	// --- final -------------------------------------------------------------

	async function createFinalHere() {
		if (!client) return;
		error = '';
		try {
			const f = await client.createFinal();
			update({ finalId: f.id });
			await tick();
			root?.querySelector<HTMLElement>('[data-final] input')?.focus();
		} catch {
			error = t.board.createFailed;
		}
	}
	async function pickFinal(fid: string) {
		update({ finalId: fid });
		await tick();
		root?.querySelector<HTMLElement>('[data-final] input')?.focus();
		say(t.board.finalPicked);
	}
	async function removeFinal() {
		update({ finalId: null });
		await tick();
		root?.querySelector<HTMLElement>('[data-final] [data-primary]')?.focus();
		say(t.board.finalRemoved);
	}
	function editFinal(f: BankFinal, changes: Partial<BankFinal>) {
		client?.editFinal({ ...f, ...changes });
	}
	const focusFinal = (f: BankFinal, field: string | null) =>
		client?.focus(field ? f.id : null, field ?? undefined);

	// --- issues ------------------------------------------------------------

	function target(i: BoardIssue): HTMLElement | null {
		if (!root || !board) return null;
		const slotOf = (round: Round, slot: number) => slotEl(round, slot);
		switch (i.kind) {
			case 'name':
				return root.querySelector('#' + uidBase + '-name');
			case 'emptySlot':
			case 'missing':
				return slotOf(i.round, i.slot)?.querySelector('[data-primary]') ?? null;
			case 'incomplete': {
				const s = slotOf(i.round, i.slot);
				return i.rows.length
					? (s?.querySelectorAll<HTMLElement>('.tile')[i.rows[0]!] ?? null)
					: (s?.querySelector('.name') ?? null);
			}
			case 'duplicate': {
				const at = board.round1.indexOf(i.categoryId);
				const s = at >= 0 ? slotOf(1, at) : slotOf(2, board.round2?.indexOf(i.categoryId) ?? 0);
				return s?.querySelector('.name') ?? null;
			}
			case 'finalMissing':
				return root.querySelector('[data-final] [data-primary]');
			case 'finalIncomplete':
				return root.querySelector('[data-final] input, [data-final] textarea');
		}
	}
	function goTo(i: BoardIssue) {
		target(i)?.focus();
	}

	// --- start -------------------------------------------------------------

	async function start() {
		if (!session || !client || !board || starting) return;
		starting = true;
		error = '';
		try {
			await client.flush();
			const res = await session.call<{ code: string; secret: string }>('host:create', {
				boardId: board.id
			});
			session.remember({ code: res.code, role: 'host', secret: res.secret });
			await goto('/host');
		} catch (e) {
			error = errorText(e as ErrorCode);
			starting = false;
		}
	}
</script>

<svelte:head>
	<title>{title} · {t.board.title} · Festquiz</title>
</svelte:head>

<main class="ed-main" bind:this={root}>
	<EditorHeader
		backHref="/bank?flik=braden"
		title={t.board.title}
		save={board ? client?.save : undefined}
	/>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && data}
			{#if !board}
				<EditorNotFound href="/bank?flik=braden" />
			{:else}
				<div class="ed-field name-field">
					<label for="{uidBase}-name">{t.board.nameLabel}</label>
					<input
						id="{uidBase}-name"
						class="ed-input"
						type="text"
						autocomplete="off"
						maxlength={NAME_MAX}
						placeholder={t.board.nameHint}
						aria-describedby="{uidBase}-name-c"
						value={board.name}
						oninput={(e) => update({ name: e.currentTarget.value })}
						onfocus={() => client?.focus(board.id, 'name')}
						onblur={() => client?.focus(null)}
					/>
					<CharCount id="{uidBase}-name-c" value={board.name} max={NAME_MAX} />
				</div>

				<section class="status" class:ok={startable} aria-labelledby="{uidBase}-status">
					<h2 id="{uidBase}-status">{t.board.statusTitle}</h2>
					{#if startable}
						<p class="ready">{t.board.ready}</p>
					{/if}
					{#if issues.length}
						<p class="lead">{startable ? t.board.readyLater : t.board.fixTitle}</p>
						<ul class="issues">
							{#each issues as issue, n (n)}
								<li>
									<button type="button" class="issue" onclick={() => goTo(issue)}>
										{issueText(data, issue)}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					<p class="note">{t.board.note}</p>
					{#if startable && local}
						<Button size="lg" disabled={starting} onclick={start}
							>{starting ? t.board.starting : t.board.start}</Button
						>
					{:else if startable}
						<p class="note">{t.board.startOnHost}</p>
					{/if}
					<p class="error" role="alert">{error}</p>
				</section>

				<section class="controls" aria-label={t.board.columnsLabel}>
					<div role="group" aria-labelledby="{uidBase}-cols" class="cols">
						<span id="{uidBase}-cols" class="cols-label">{t.board.columnsLabel}</span>
						{#each Array.from({ length: MAX_SLOTS - MIN_SLOTS + 1 }, (_, i) => i + MIN_SLOTS) as n (n)}
							<button
								type="button"
								class="seg"
								aria-pressed={board.round1.length === n}
								aria-label={t.board.columnsCount(n)}
								onclick={() => setCount(n)}>{n}</button
							>
						{/each}
					</div>
					<Button variant="secondary" onclick={doFill}>{t.board.fillRest}</Button>
				</section>

				<p class="hint">{t.board.editHint} {t.board.saved}</p>

				<section class="round" aria-labelledby="{uidBase}-r1">
					<h2 id="{uidBase}-r1">{t.board.round1}</h2>
					<BoardEditorGrid
						bank={data}
						round={1}
						slots={board.round1}
						values={ROUND1_VALUES}
						onedit={editCategory}
						onopenclue={(slot, row) => openClue(1, slot, row)}
						onpick={(slot) => askPick(1, slot)}
						oncreate={(slot) => createHere(1, slot)}
						onremove={(slot) => removeSlot(1, slot)}
						onfocusfield={focusField}
					/>
				</section>

				{#if board.round2}
					<section class="round" aria-labelledby="{uidBase}-r2">
						<div class="round-head">
							<h2 id="{uidBase}-r2" tabindex="-1">{t.board.round2}</h2>
							<Button variant="ghost" onclick={toggleRound2}>{t.board.removeRound2}</Button>
						</div>
						<BoardEditorGrid
							bank={data}
							round={2}
							slots={board.round2}
							values={ROUND2_VALUES}
							onedit={editCategory}
							onopenclue={(slot, row) => openClue(2, slot, row)}
							onpick={(slot) => askPick(2, slot)}
							oncreate={(slot) => createHere(2, slot)}
							onremove={(slot) => removeSlot(2, slot)}
							onfocusfield={focusField}
						/>
					</section>
				{:else}
					<div class="add-round">
						<Button variant="secondary" data-add-round onclick={toggleRound2}
							>{t.board.addRound2}</Button
						>
						<span class="hint">{t.board.round2Hint}</span>
					</div>
				{/if}

				<section class="round final" aria-labelledby="{uidBase}-fin" data-final>
					<h2 id="{uidBase}-fin">{t.board.final}</h2>
					{#if board.finalId === null}
						<p class="hint">{t.board.finalEmpty}</p>
						<div class="row">
							<Button variant="secondary" data-primary onclick={() => finalPicker?.show()}
								>{t.board.finalPick}</Button
							>
							<Button variant="secondary" onclick={createFinalHere}>{t.board.finalCreate}</Button>
						</div>
					{:else if !final}
						<p class="hint">{t.board.finalGone}</p>
						<div class="row">
							<Button data-primary onclick={() => finalPicker?.show()}>{t.board.finalPick}</Button>
							<Button variant="secondary" onclick={createFinalHere}>{t.board.finalCreate}</Button>
							<Button variant="ghost" onclick={() => removeFinal()}>{t.board.finalRemove}</Button>
						</div>
					{:else}
						<div class="card">
							<div class="ed-field">
								<label for="{uidBase}-fc">{t.editor.finalCategory}</label>
								<input
									id="{uidBase}-fc"
									class="ed-input"
									type="text"
									autocomplete="off"
									maxlength={NAME_MAX}
									aria-describedby="{uidBase}-fc-c"
									value={final.category}
									oninput={(e) => editFinal(final, { category: e.currentTarget.value })}
									onfocus={() => focusFinal(final, 'category')}
									onblur={() => focusFinal(final, null)}
								/>
								<CharCount id="{uidBase}-fc-c" value={final.category} max={NAME_MAX} />
							</div>
							<div class="ed-field">
								<label for="{uidBase}-fq">{t.editor.finalQuestion}</label>
								<textarea
									id="{uidBase}-fq"
									class="ed-input"
									rows="3"
									maxlength={QUESTION_MAX}
									aria-describedby="{uidBase}-fq-c"
									value={final.question}
									oninput={(e) => editFinal(final, { question: e.currentTarget.value })}
									onfocus={() => focusFinal(final, 'question')}
									onblur={() => focusFinal(final, null)}
								></textarea>
								<CharCount id="{uidBase}-fq-c" value={final.question} max={QUESTION_MAX} />
							</div>
							<div class="ed-field">
								<label for="{uidBase}-fa">{t.editor.finalAnswer}</label>
								<input
									id="{uidBase}-fa"
									class="ed-input"
									type="text"
									autocomplete="off"
									maxlength={ANSWER_MAX}
									aria-describedby="{uidBase}-fa-c"
									value={final.answer}
									oninput={(e) => editFinal(final, { answer: e.currentTarget.value })}
									onfocus={() => focusFinal(final, 'answer')}
									onblur={() => focusFinal(final, null)}
								/>
								<CharCount id="{uidBase}-fa-c" value={final.answer} max={ANSWER_MAX} />
							</div>
							<p class="state" class:ok={isPlayableFinal(final)}>
								{isPlayableFinal(final) ? t.editor.finalReady : t.issue.finalIncomplete}
							</p>
							<div class="row">
								<Button variant="secondary" onclick={() => finalPicker?.show()}
									>{t.board.finalChange}</Button
								>
								<Button variant="ghost" onclick={() => removeFinal()}>{t.board.finalRemove}</Button>
							</div>
						</div>
					{/if}
				</section>

				<p class="sr-only" role="status">{announce}</p>

				{#if clueRef && clueCategory}
					<ClueDialog
						bind:this={dialog}
						category={clueCategory}
						row={clueRef.row}
						values={clueRef.round === 1 ? ROUND1_VALUES : ROUND2_VALUES}
						onedit={editCategory}
						onrow={(r) => clueRef && (clueRef = { ...clueRef, row: r })}
						onclose={clueClosed}
						onfocusfield={(f) => focusField(clueCategory!.id, f)}
					/>
				{/if}
				<CategoryPicker bind:this={picker} categories={data.categories} {taken} onpick={picked} />
				<FinalPicker bind:this={finalPicker} finals={data.finals} onpick={pickFinal} />
				<Confirm
					bind:this={confirm}
					title={t.board.confirmTitle}
					text={pending.text}
					confirmLabel={t.board.confirmYes}
					onconfirm={() => pending.run()}
				/>
			{/if}
		{/if}
	</AdminGate>
</main>

<style>
	main {
		max-inline-size: 80rem;
	}

	.name-field {
		max-inline-size: 30rem;
	}

	.status {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px solid var(--color-wait);
		border-radius: var(--radius-m);
		background: rgb(255 197 102 / 0.08);
	}

	.status.ok {
		border-color: var(--color-ok);
		background: rgb(94 230 160 / 0.08);
	}

	h2 {
		margin: 0;
		font-size: var(--text-lg);
		font-family: var(--font-body);
		font-weight: 700;
	}

	.status p {
		margin: 0;
	}

	.ready {
		color: var(--color-ok);
		font-size: var(--text-md);
		font-weight: 800;
	}

	.lead {
		font-weight: 650;
	}

	.note,
	.hint {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.issues {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.issue {
		min-block-size: var(--target-min);
		padding: 0.4em 0;
		border: 0;
		background: none;
		color: var(--color-tungsten);
		font: inherit;
		text-align: start;
		text-decoration: underline;
		text-underline-offset: 0.25em;
		cursor: pointer;
	}

	.issue:hover {
		color: var(--color-ice);
	}

	.issue:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.error {
		color: var(--color-bad);
		font-weight: 650;
	}

	.error:empty {
		display: none;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4);
	}

	.cols {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.cols-label {
		margin-inline-end: var(--space-2);
		font-weight: 650;
	}

	.seg {
		min-inline-size: var(--target-min);
		min-block-size: var(--target-min);
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.seg[aria-pressed='true'] {
		border-color: var(--color-ice);
		background: var(--color-curtain-raised);
		box-shadow: inset 0 -3px 0 var(--color-ice);
	}

	.seg:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.round {
		display: grid;
		gap: var(--space-3);
	}

	.round-head,
	.add-round,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.round-head {
		justify-content: space-between;
	}

	.final .card {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 38rem;
		padding: var(--space-5);
		border: 1px solid rgb(255 160 180 / 0.32);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
	}

	.state {
		margin: 0;
		color: var(--color-wait);
		font-weight: 650;
	}

	.state.ok {
		color: var(--color-ok);
	}
</style>
