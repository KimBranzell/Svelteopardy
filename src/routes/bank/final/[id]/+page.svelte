<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { isPlayableFinal } from '$lib/bank/ops.ts';
	import { ANSWER_MAX, NAME_MAX, QUESTION_MAX } from '$lib/bank/limits.ts';
	import type { BankFinal } from '$lib/bank/types.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import CharCount from '$lib/bank-ui/CharCount.svelte';
	import SaveStatus from '$lib/bank-ui/SaveStatus.svelte';
	import { bank as t } from '$lib/strings.ts';

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();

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
	const final = $derived(client?.bank?.finals.find((f) => f.id === id) ?? null);
	const ready = $derived(final ? isPlayableFinal(final) : false);
	const title = $derived(final?.category.trim() || t.page.unnamedFinal);

	function edit(f: BankFinal, changes: Partial<BankFinal>) {
		client?.editFinal({ ...f, ...changes });
	}
	const focus = (f: BankFinal, field: string | null) =>
		client?.focus(field ? f.id : null, field ?? undefined);
</script>

<svelte:head>
	<title>{title} · {t.editor.finalTitle} · Festquiz</title>
</svelte:head>

<main>
	<header class="top">
		<a class="link" href="/bank?flik=finaler">← {t.editor.back}</a>
	</header>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && client.bank}
			{#if !final}
				<section class="missing">
					<h1>{t.editor.notFound}</h1>
					<p>{t.editor.notFoundText}</p>
					<a class="btn-link" href="/bank?flik=finaler">{t.editor.back}</a>
				</section>
			{:else}
				<div class="title-row">
					<h1>{t.editor.finalTitle}</h1>
					<SaveStatus state={client.save} />
				</div>

				<section class="banner" class:ok={ready} aria-labelledby="missing-h">
					{#if ready}
						<h2 id="missing-h">{t.editor.finalReady}</h2>
					{:else}
						<h2 id="missing-h">{t.editor.finalMissingTitle}</h2>
						<ul>
							{#if !final.category.trim()}<li>{t.editor.missingFinalCategory}</li>{/if}
							{#if !final.question.trim()}<li>{t.editor.missingFinalQuestion}</li>{/if}
							{#if !final.answer.trim()}<li>{t.editor.missingFinalAnswer}</li>{/if}
						</ul>
					{/if}
				</section>

				<div class="card">
					<div class="field">
						<label for="f-cat">{t.editor.finalCategory}</label>
						<input
							id="f-cat"
							type="text"
							autocomplete="off"
							maxlength={NAME_MAX}
							aria-describedby="f-cat-c"
							value={final.category}
							oninput={(e) => edit(final, { category: e.currentTarget.value })}
							onfocus={() => focus(final, 'category')}
							onblur={() => focus(final, null)}
						/>
						<CharCount id="f-cat-c" value={final.category} max={NAME_MAX} />
					</div>
					<div class="field">
						<label for="f-q">{t.editor.finalQuestion}</label>
						<textarea
							id="f-q"
							rows="5"
							maxlength={QUESTION_MAX}
							aria-describedby="f-q-c"
							value={final.question}
							oninput={(e) => edit(final, { question: e.currentTarget.value })}
							onfocus={() => focus(final, 'question')}
							onblur={() => focus(final, null)}
						></textarea>
						<CharCount id="f-q-c" value={final.question} max={QUESTION_MAX} />
					</div>
					<div class="field">
						<label for="f-a">{t.editor.finalAnswer}</label>
						<input
							id="f-a"
							type="text"
							autocomplete="off"
							maxlength={ANSWER_MAX}
							aria-describedby="f-a-c"
							value={final.answer}
							oninput={(e) => edit(final, { answer: e.currentTarget.value })}
							onfocus={() => focus(final, 'answer')}
							onblur={() => focus(final, null)}
						/>
						<CharCount id="f-a-c" value={final.answer} max={ANSWER_MAX} />
					</div>
				</div>
			{/if}
		{/if}
	</AdminGate>
</main>

<style>
	main {
		display: grid;
		align-content: start;
		gap: var(--space-4);
		max-inline-size: 38rem;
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

	.card {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-5);
		border: 1px solid rgb(255 160 180 / 0.32);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.field {
		display: grid;
		gap: var(--space-1);
	}

	label {
		font-weight: 650;
	}

	textarea,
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

	textarea {
		resize: vertical;
	}

	textarea:focus-visible,
	input:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
</style>
