<script lang="ts">
	import { onMount } from 'svelte';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getBankClient, type BankClient, type SaveState } from '$lib/client/bank.svelte.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import {
		AI_CALL_TIMEOUT_MS,
		AI_KEY_MAX,
		ANSWER_MS_MAX,
		ANSWER_MS_MIN,
		BUZZ_MS_MAX,
		BUZZ_MS_MIN,
		IMPORT_MAX
	} from '$lib/bank/limits.ts';
	import AdminGate from '$lib/bank-ui/AdminGate.svelte';
	import SaveStatus from '$lib/bank-ui/SaveStatus.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { errorText, settings as t } from '$lib/strings.ts';

	let session = $state<ReturnType<typeof getSession>>();
	let client = $state<BankClient>();
	let loaded = $state(false);
	let loadError = $state(false);
	let timerError = $state('');

	// Values as typed (strings); the saved values are whole seconds.
	let buzz = $state('');
	let answer = $state('');
	let buzzErr = $state('');
	let answerErr = $state('');
	let saveState = $state<SaveState>('idle');
	let saved = { buzz: 0, answer: 0 };

	let aiEnabled = $state(false);
	let aiHint = $state<string | null>(null);
	let aiKey = $state('');
	let aiBusy = $state<'' | 'save' | 'remove'>('');
	let aiMessage = $state('');
	let aiProblem = $state('');

	let busy = $state<'' | 'export' | 'import'>('');
	let fileInput = $state<HTMLInputElement>();
	let message = $state('');
	let problem = $state('');

	const RANGES = {
		buzz: [BUZZ_MS_MIN / 1000, BUZZ_MS_MAX / 1000],
		answer: [ANSWER_MS_MIN / 1000, ANSWER_MS_MAX / 1000]
	} as const;

	onMount(() => {
		session = getSession();
		client = getBankClient();
		void client.open();
	});

	function load() {
		if (!session) return;
		loadError = false;
		// A failed status load fails the whole load (one retry button), like the timers.
		Promise.all([
			session.call<{ settings: { buzzMs: number; answerMs: number } }>('settings:get'),
			session.call<{ enabled: boolean; hint: string | null }>('ai:status')
		]).then(
			([res, ai]) => {
				saved = { buzz: res.settings.buzzMs / 1000, answer: res.settings.answerMs / 1000 };
				buzz = String(saved.buzz);
				answer = String(saved.answer);
				aiEnabled = ai.enabled;
				aiHint = ai.hint;
				loaded = true;
			},
			() => (loadError = true)
		);
	}

	// Load the saved timers once access is granted.
	let requested = false;
	$effect(() => {
		if (!session || client?.access !== 'granted' || requested) return;
		requested = true;
		load();
	});

	function parse(v: string | number | null, [min, max]: readonly [number, number]): number | null {
		const trimmed = String(v ?? '').trim();
		if (!/^\d+$/.test(trimmed)) return null;
		const n = Number(trimmed);
		return n >= min && n <= max ? n : null;
	}

	async function commit() {
		if (!session) return;
		const b = parse(buzz, RANGES.buzz);
		const a = parse(answer, RANGES.answer);
		buzzErr = b === null ? t.rangeError(...RANGES.buzz) : '';
		answerErr = a === null ? t.rangeError(...RANGES.answer) : '';
		if (b === null || a === null) {
			saveState = 'idle';
			return;
		}
		if (b === saved.buzz && a === saved.answer && saveState !== 'error') return;
		saveState = 'saving';
		try {
			const res = await session.call<{ settings: { buzzMs: number; answerMs: number } }>(
				'settings:save',
				{ settings: { buzzMs: b * 1000, answerMs: a * 1000 } }
			);
			saved = { buzz: res.settings.buzzMs / 1000, answer: res.settings.answerMs / 1000 };
			saveState = 'saved';
			timerError = '';
		} catch (e) {
			saveState = 'error';
			timerError = errorText(e as ErrorCode);
		}
	}

	async function saveKey(e: SubmitEvent) {
		e.preventDefault();
		if (!session || aiBusy || !aiKey.trim()) return;
		aiBusy = 'save';
		aiMessage = '';
		aiProblem = '';
		try {
			const res = await session.call<{ enabled: boolean; hint: string | null }>(
				'ai:saveKey',
				{ key: aiKey.trim() },
				{ timeoutMs: AI_CALL_TIMEOUT_MS }
			);
			aiEnabled = res.enabled;
			aiHint = res.hint;
			aiKey = '';
			aiMessage = t.aiSaved;
		} catch (err) {
			aiProblem = errorText(err as ErrorCode);
		} finally {
			aiBusy = '';
		}
	}

	async function removeKey() {
		if (!session || aiBusy) return;
		aiBusy = 'remove';
		aiMessage = '';
		aiProblem = '';
		try {
			const res = await session.call<{ enabled: boolean; hint: string | null }>('ai:removeKey');
			aiEnabled = res.enabled;
			aiHint = res.hint;
		} catch (err) {
			aiProblem = errorText(err as ErrorCode);
		} finally {
			aiBusy = '';
		}
	}

	const pad = (n: number) => String(n).padStart(2, '0');
	function localDate(d = new Date()) {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	async function exportBank() {
		if (!session || busy) return;
		busy = 'export';
		message = '';
		problem = '';
		try {
			const res = await session.call<{ bank: unknown }>('bank:export');
			const name = `festquiz-bank-${localDate()}.json`;
			const blob = new Blob([JSON.stringify(res.bank, null, 2)], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = name;
			document.body.append(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 10000);
			message = t.exported(name);
		} catch {
			problem = t.exportFailed;
		} finally {
			busy = '';
		}
	}

	async function onFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !session || busy) return;
		message = '';
		problem = '';
		if (file.size > IMPORT_MAX) {
			problem = t.tooBig;
			return;
		}
		busy = 'import';
		try {
			let data: unknown;
			try {
				data = JSON.parse(await file.text());
			} catch {
				problem = t.notBank;
				return;
			}
			const res = await session.call<{
				summary: { added: number; updated: number; unchanged: number; skipped: number };
			}>('bank:import', { data });
			const s = res.summary;
			message = `${t.imported} ${t.summary(s.added, s.updated, s.unchanged, s.skipped)}`;
			await client?.refresh(); // never rejects: a failed sync retries on its own
		} catch (err) {
			problem = errorText(err as ErrorCode);
		} finally {
			busy = '';
		}
	}
</script>

<svelte:head><title>{t.title} · Festquiz</title></svelte:head>

<main>
	<header class="top">
		<a class="link" href="/">← {t.back}</a>
	</header>

	<AdminGate access={client?.access ?? 'checking'} status={session?.status ?? 'connecting'}>
		<h1>{t.title}</h1>

		<section aria-labelledby="timers-h">
			<div class="head">
				<h2 id="timers-h">{t.timersTitle}</h2>
				<SaveStatus state={saveState} />
			</div>
			<p class="lede">{t.timersLede}</p>
			{#if loadError}
				<p class="error" role="alert">{t.loadFailed}</p>
				<div><Button variant="secondary" onclick={load}>{t.retry}</Button></div>
			{:else if !loaded}
				<p class="lede" role="status">{t.loading}</p>
			{:else}
				<div class="fields">
					<div class="field">
						<label for="buzz">{t.buzz}</label>
						<input
							id="buzz"
							class="num"
							type="number"
							inputmode="numeric"
							min={RANGES.buzz[0]}
							max={RANGES.buzz[1]}
							step="1"
							bind:value={buzz}
							onchange={commit}
							aria-invalid={buzzErr ? 'true' : undefined}
							aria-describedby="buzz-help{buzzErr ? ' buzz-err' : ''}"
						/>
						<p class="help" id="buzz-help">{t.buzzHelp(...RANGES.buzz)}</p>
						<p class="error" id="buzz-err" role="alert">{buzzErr}</p>
					</div>
					<div class="field">
						<label for="answer">{t.answer}</label>
						<input
							id="answer"
							class="num"
							type="number"
							inputmode="numeric"
							min={RANGES.answer[0]}
							max={RANGES.answer[1]}
							step="1"
							bind:value={answer}
							onchange={commit}
							aria-invalid={answerErr ? 'true' : undefined}
							aria-describedby="answer-help{answerErr ? ' answer-err' : ''}"
						/>
						<p class="help" id="answer-help">{t.answerHelp(...RANGES.answer)}</p>
						<p class="error" id="answer-err" role="alert">{answerErr}</p>
					</div>
				</div>
				<p class="error" role="alert">{timerError}</p>
			{/if}
		</section>

		<section aria-labelledby="ai-h">
			<h2 id="ai-h">{t.aiTitle}</h2>
			<p class="lede">{t.aiLede}</p>
			<p class="lede">
				<a
					class="link"
					href="https://platform.claude.com/settings/keys"
					target="_blank"
					rel="noopener noreferrer">{t.aiLink}<span class="sr-only"> {t.aiNewTab}</span></a
				>
			</p>
			{#if loaded}
				{#if aiEnabled}
					<div class="row keyrow">
						<p class="lede">{t.aiHasKey(aiHint ?? '')}</p>
						<Button
							variant="secondary"
							aria-disabled={aiBusy ? 'true' : undefined}
							onclick={removeKey}>{aiBusy === 'remove' ? t.aiRemoving : t.aiRemove}</Button
						>
					</div>
				{:else}
					<form class="keyform" onsubmit={saveKey}>
						<div class="field">
							<label for="ai-key">{t.aiKeyLabel}</label>
							<input
								id="ai-key"
								class="key"
								type="password"
								autocomplete="off"
								spellcheck="false"
								maxlength={AI_KEY_MAX}
								bind:value={aiKey}
							/>
						</div>
						<Button type="submit" aria-disabled={aiBusy ? 'true' : undefined}
							>{aiBusy === 'save' ? t.aiSaving : t.aiSave}</Button
						>
					</form>
				{/if}
			{/if}
			<p class="result" role="status">{aiMessage}</p>
			<p class="error" role="alert">{aiProblem}</p>
		</section>

		<section aria-labelledby="backup-h">
			<h2 id="backup-h">{t.backupTitle}</h2>
			<p class="lede">{t.backupLede}</p>
			<div class="row">
				<Button aria-disabled={busy !== '' ? 'true' : undefined} onclick={exportBank}
					>{busy === 'export' ? t.exporting : t.export}</Button
				>
				<Button
					variant="secondary"
					aria-disabled={busy !== '' ? 'true' : undefined}
					onclick={() => !busy && fileInput?.click()}
					>{busy === 'import' ? t.importing : t.import}</Button
				>
				<input
					bind:this={fileInput}
					class="sr-only"
					type="file"
					accept=".json,application/json"
					tabindex="-1"
					aria-label={t.importLabel}
					onchange={onFile}
				/>
			</div>
			<p class="result" role="status">{message}</p>
			<p class="error" role="alert">{problem}</p>
		</section>
	</AdminGate>
</main>

<style>
	main {
		display: grid;
		align-content: start;
		gap: var(--space-5);
		max-inline-size: 44rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-5) var(--space-5) var(--space-8);
	}

	.link {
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

	h1 {
		margin: 0;
		font-size: clamp(2.5rem, 9vw, 4rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	section {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h2 {
		margin: 0;
		font-size: var(--text-xl);
	}

	.lede {
		margin: 0;
		color: var(--color-dust);
	}

	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4) var(--space-5);
	}

	.field {
		display: grid;
		align-content: start;
		gap: var(--space-1);
		flex: 1 1 14rem;
	}

	label {
		font-weight: 650;
	}

	.num {
		inline-size: 8rem;
		min-block-size: var(--target-min);
		padding: 0.5em 0.9em;
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
	}

	.num[aria-invalid='true'] {
		border-color: var(--color-bad);
	}

	.num:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.help {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	.result {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-ok);
		font-weight: 600;
	}

	.keyform {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--space-3);
	}

	.keyform .field {
		flex: 1 1 18rem;
	}

	.key {
		min-block-size: var(--target-min);
		padding: 0.5em 0.9em;
		border: 2px solid rgb(255 233 207 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		color: var(--color-tungsten);
		font: inherit;
	}

	.key:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.keyrow {
		align-items: center;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
</style>
