<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { loadAiEnabled } from '$lib/client/aiStatus.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { badRows, isPlayableCategory } from '$lib/bank/ops.ts';
	import type { BankCategory } from '$lib/bank/types.ts';
	import AiCategoryDialog from '$lib/bank-ui/AiCategoryDialog.svelte';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import CategoryColumn from '$lib/bank-ui/CategoryColumn.svelte';
	import ClueDialog from '$lib/bank-ui/ClueDialog.svelte';
	import EditorHeader from '$lib/bank-ui/EditorHeader.svelte';
	import EditorNotFound from '$lib/bank-ui/EditorNotFound.svelte';
	import MissingBanner from '$lib/bank-ui/MissingBanner.svelte';
	import '$lib/bank-ui/editor.css';
	import { ROUND1_VALUES } from '$lib/game/constants.ts';
	import Button from '$lib/ui/Button.svelte';
	import { bank as t } from '$lib/strings.ts';

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();
	let dialog = $state<ClueDialog>();
	let board = $state<HTMLElement>();
	let row = $state(0);
	let aiDialog = $state<AiCategoryDialog>();
	let aiEnabled = $state(false);
	let aiApplied = $state('');

	onMount(() => {
		session = getSession();
		client = getBankClient();
		void client.open();
	});
	onDestroy(() => {
		client?.focus(null);
		void client?.flush();
	});

	$effect(() => {
		if (client?.access !== 'granted' || !session) return;
		let live = true;
		void loadAiEnabled(session).then((on) => {
			if (live) aiEnabled = on;
		});
		return () => (live = false);
	});

	const id = $derived($page.params.id ?? '');
	const category = $derived(client?.bank?.categories.find((c) => c.id === id) ?? null);
	const bad = $derived(category ? new Set(badRows(category)) : new Set<number>());
	const missing = $derived(
		category
			? [
					...(category.name.trim().length === 0 ? [t.editor.missingName] : []),
					...ROUND1_VALUES.flatMap((v, r) => (bad.has(r) ? [t.editor.missingClue(v)] : []))
				]
			: []
	);
	const ready = $derived(category ? isPlayableCategory(category) : false);
	const title = $derived(category?.name.trim() || t.page.unnamedCategory);

	function edit(c: BankCategory) {
		client?.editCategory(c);
	}

	async function open(r: number) {
		row = r;
		await tick();
		dialog?.show();
	}

	function closed() {
		client?.focus(null);
		board?.querySelectorAll<HTMLElement>('.tile')[row]?.focus();
	}
</script>

<svelte:head>
	<title>{title} · {t.editor.categoryTitle} · Festquiz</title>
</svelte:head>

<main class="ed-main">
	<EditorHeader
		backHref="/bank"
		title={t.editor.categoryTitle}
		save={client?.bank && category ? client.save : undefined}
	/>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && client.bank}
			{#if !category}
				<EditorNotFound href="/bank" />
			{:else}
				<MissingBanner
					ok={ready}
					okText={t.editor.allReady}
					title={t.editor.missingTitle}
					items={missing}
				/>

				{#if aiEnabled && session}
					<div class="ai">
						<Button
							variant="secondary"
							onclick={() => {
								aiApplied = '';
								aiDialog?.show();
							}}>{t.ai.suggest}</Button
						>
						<p class="sr-note" role="status">{aiApplied}</p>
					</div>
					<AiCategoryDialog
						bind:this={aiDialog}
						{category}
						values={ROUND1_VALUES}
						{session}
						onapply={(c) => {
							edit(c);
							aiApplied = t.ai.applied;
						}}
					/>
				{/if}

				<div class="board" bind:this={board}>
					<CategoryColumn
						{category}
						values={ROUND1_VALUES}
						onedit={edit}
						onopenclue={open}
						onfocusfield={(f) => client?.focus(f ? category.id : null, f ?? undefined)}
					/>
				</div>

				<ClueDialog
					bind:this={dialog}
					{category}
					{row}
					values={ROUND1_VALUES}
					onedit={edit}
					onrow={(r) => (row = r)}
					onclose={closed}
					onfocusfield={(f) => client?.focus(f ? category.id : null, f ?? undefined)}
				/>
			{/if}
		{/if}
	</AdminGate>
</main>

<style>
	main {
		max-inline-size: 30rem;
	}

	.ai {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
	}

	.sr-note {
		margin: 0;
		color: var(--color-dust);
	}

	.sr-note:empty {
		display: none;
	}
</style>
