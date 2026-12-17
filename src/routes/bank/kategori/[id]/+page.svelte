<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { badRows, isPlayableCategory } from '$lib/bank/ops.ts';
	import type { BankCategory } from '$lib/bank/types.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import CategoryColumn from '$lib/bank-ui/CategoryColumn.svelte';
	import ClueDialog from '$lib/bank-ui/ClueDialog.svelte';
	import SaveStatus from '$lib/bank-ui/SaveStatus.svelte';
	import { ROUND1_VALUES } from '$lib/game/constants.ts';
	import { bank as t } from '$lib/strings.ts';

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();
	let dialog = $state<ClueDialog>();
	let board = $state<HTMLElement>();
	let row = $state(0);

	onMount(() => {
		session = getSession();
		client = getBankClient();
		void client.open();
	});
	onDestroy(() => {
		client?.focus(null);
		void client?.flush();
	});

	const id = $derived($page.params.id ?? '');
	const category = $derived(client?.bank?.categories.find((c) => c.id === id) ?? null);
	const bad = $derived(category ? new Set(badRows(category)) : new Set<number>());
	const missingName = $derived(category ? category.name.trim().length === 0 : false);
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

<main>
	<header class="top">
		<a class="link" href="/bank">← {t.editor.back}</a>
	</header>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && client.bank}
			{#if !category}
				<section class="missing">
					<h1>{t.editor.notFound}</h1>
					<p>{t.editor.notFoundText}</p>
					<a class="btn-link" href="/bank">{t.editor.back}</a>
				</section>
			{:else}
				<div class="title-row">
					<h1>{t.editor.categoryTitle}</h1>
					<SaveStatus state={client.save} />
				</div>

				<section class="banner" class:ok={ready} aria-labelledby="missing-h">
					{#if ready}
						<h2 id="missing-h">{t.editor.allReady}</h2>
					{:else}
						<h2 id="missing-h">{t.editor.missingTitle}</h2>
						<ul>
							{#if missingName}<li>{t.editor.missingName}</li>{/if}
							{#each ROUND1_VALUES as value, r (r)}
								{#if bad.has(r)}<li>{t.editor.missingClue(value)}</li>{/if}
							{/each}
						</ul>
					{/if}
				</section>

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
		display: grid;
		align-content: start;
		gap: var(--space-4);
		max-inline-size: 30rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-5) var(--space-5) var(--space-8);
	}

	.top {
		display: flex;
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

	.link:hover {
		color: var(--color-tungsten);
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

	.title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h1 {
		margin: 0;
		font-size: clamp(2.5rem, 9vw, 4rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.missing {
		display: grid;
		justify-items: start;
		gap: var(--space-4);
		padding-block: var(--space-6);
	}

	.missing p {
		margin: 0;
		color: var(--color-dust);
	}

	.banner {
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-wait);
		border-radius: var(--radius-m);
		background: rgb(255 197 102 / 0.08);
	}

	.banner.ok {
		border-color: var(--color-ok);
		background: rgb(94 230 160 / 0.08);
	}

	.banner h2 {
		margin: 0;
		font-size: var(--text-md);
		font-family: var(--font-body);
		font-weight: 700;
	}

	.banner ul {
		margin: var(--space-2) 0 0;
		padding-inline-start: 1.25em;
		color: var(--color-dust);
	}
</style>
