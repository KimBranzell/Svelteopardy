<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/stores';
	import { getBankClient, type BankClient } from '$lib/client/bank.svelte.ts';
	import { loadAiEnabled } from '$lib/client/aiStatus.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { isPlayableFinal } from '$lib/bank/ops.ts';
	import { ANSWER_MAX, NAME_MAX, QUESTION_MAX } from '$lib/bank/limits.ts';
	import type { BankFinal } from '$lib/bank/types.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import AiFinalDialog from '$lib/bank-ui/AiFinalDialog.svelte';
	import CharCount from '$lib/bank-ui/CharCount.svelte';
	import EditorHeader from '$lib/bank-ui/EditorHeader.svelte';
	import EditorNotFound from '$lib/bank-ui/EditorNotFound.svelte';
	import MissingBanner from '$lib/bank-ui/MissingBanner.svelte';
	import '$lib/bank-ui/editor.css';
	import Button from '$lib/ui/Button.svelte';
	import { bank as t } from '$lib/strings.ts';

	let client = $state<BankClient>();
	let session = $state<ReturnType<typeof getSession>>();
	let aiDialog = $state<AiFinalDialog>();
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
	const final = $derived(client?.bank?.finals.find((f) => f.id === id) ?? null);
	const ready = $derived(final ? isPlayableFinal(final) : false);
	const missing = $derived(
		final
			? [
					...(final.category.trim() ? [] : [t.editor.missingFinalCategory]),
					...(final.question.trim() ? [] : [t.editor.missingFinalQuestion]),
					...(final.answer.trim() ? [] : [t.editor.missingFinalAnswer])
				]
			: []
	);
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

<main class="ed-main">
	<EditorHeader
		backHref="/bank?flik=finaler"
		title={t.editor.finalTitle}
		save={client?.bank && final ? client.save : undefined}
	/>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		{#if client && client.bank}
			{#if !final}
				<EditorNotFound href="/bank?flik=finaler" />
			{:else}
				<MissingBanner
					ok={ready}
					okText={t.editor.finalReady}
					title={t.editor.finalMissingTitle}
					items={missing}
				/>

				{#if aiEnabled && session}
					<div class="ai">
						<Button
							variant="secondary"
							onclick={() => {
								aiApplied = '';
								aiDialog?.show();
							}}>{t.ai.suggestFinal}</Button
						>
						<p class="sr-note" role="status">{aiApplied}</p>
					</div>
					<AiFinalDialog
						bind:this={aiDialog}
						{final}
						{session}
						onapply={(f) => {
							client?.editFinal(f);
							aiApplied = t.ai.finalApplied;
						}}
					/>
				{/if}

				<div class="card">
					<div class="ed-field">
						<label for="f-cat">{t.editor.finalCategory}</label>
						<input
							class="ed-input"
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
					<div class="ed-field">
						<label for="f-q">{t.editor.finalQuestion}</label>
						<textarea
							class="ed-input"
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
					<div class="ed-field">
						<label for="f-a">{t.editor.finalAnswer}</label>
						<input
							class="ed-input"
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
		max-inline-size: 38rem;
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

	.ai {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
	}

	.sr-note {
		margin: 0;
		min-block-size: 1.5em;
		color: var(--color-dust);
	}
</style>
