<script lang="ts">
	import { onMount } from 'svelte';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { normalizeCode, normalizeName } from '$lib/game/code.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { keepAwake } from '$lib/client/keepawake.ts';
	import { browserClick } from './click.ts';
	import { errorText, player } from '$lib/strings.ts';
	import Button from '$lib/ui/Button.svelte';
	import { uid } from '$lib/ui/uid.ts';

	interface Props {
		/** Fixed game code (from the URL). Omit to show a code field. */
		code?: string;
		onjoined?: (code: string) => void;
	}

	let { code: fixedCode, onjoined }: Props = $props();

	const NAME_KEY = 'festquiz:lastName';
	const session = getSession();
	const id = uid('join');

	let codeInput = $state('');
	let name = $state('');
	let busy = $state(false);
	let codeError = $state<string | null>(null);
	let nameError = $state<string | null>(null);
	let gone = $state(false);
	let codeEl = $state<HTMLInputElement>();
	let nameEl = $state<HTMLInputElement>();

	onMount(() => {
		try {
			name = localStorage.getItem(NAME_KEY) ?? '';
		} catch {
			/* storage unavailable: no pre-fill */
		}
		(fixedCode ? nameEl : codeEl)?.focus();
	});

	// Server errors that belong to the code field; everything else belongs to the name.
	const CODE_ERRORS: ErrorCode[] = ['invalidCode', 'unknownGame'];

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		keepAwake();
		browserClick().unlock();
		codeError = nameError = null;
		gone = false;
		const code = normalizeCode(fixedCode ?? codeInput);
		const cleanName = normalizeName(name);
		if (!code) {
			codeError = errorText('invalidCode');
			codeEl?.focus();
			return;
		}
		if (!cleanName) {
			nameError = errorText('invalidName');
			nameEl?.focus();
			return;
		}
		busy = true;
		try {
			const res = await session.call<{ playerId: string; secret: string }>('player:join', {
				code,
				name: cleanName
			});
			try {
				localStorage.setItem(NAME_KEY, cleanName);
			} catch {
				/* ignore */
			}
			// Only now replace any creds from another game (R29).
			session.remember({ code, role: 'player', secret: res.secret, playerId: res.playerId });
			onjoined?.(code);
		} catch (err) {
			const text = errorText(err as ErrorCode);
			if (CODE_ERRORS.includes(err as ErrorCode) && !fixedCode) {
				codeError = text;
				codeEl?.focus();
			} else {
				nameError = text;
				gone = err === 'unknownGame';
				nameEl?.focus();
			}
		} finally {
			busy = false;
		}
	}
</script>

<form class="join" onsubmit={submit} novalidate>
	{#if fixedCode}
		<p class="game">{player.join.forGame(normalizeCode(fixedCode) ?? fixedCode)}</p>
	{:else}
		<div class="field">
			<label for="{id}-code">{player.join.codeLabel}</label>
			<input
				bind:this={codeEl}
				bind:value={codeInput}
				id="{id}-code"
				class="code"
				type="text"
				maxlength="4"
				autocomplete="off"
				autocapitalize="characters"
				autocorrect="off"
				spellcheck="false"
				enterkeyhint="next"
				required
				aria-invalid={codeError ? 'true' : undefined}
				aria-describedby="{id}-code-hint{codeError ? ` ${id}-code-err` : ''}"
			/>
			<p class="hint" id="{id}-code-hint">{player.join.codeHint}</p>
			<p class="err" id="{id}-code-err" aria-live="polite">{codeError ?? ''}</p>
		</div>
	{/if}

	<div class="field">
		<label for="{id}-name">{player.join.nameLabel}</label>
		<input
			bind:this={nameEl}
			bind:value={name}
			id="{id}-name"
			type="text"
			maxlength="20"
			autocomplete="nickname"
			autocapitalize="words"
			enterkeyhint="go"
			required
			aria-invalid={nameError ? 'true' : undefined}
			aria-describedby="{id}-name-hint{nameError ? ` ${id}-name-err` : ''}"
		/>
		<p class="hint" id="{id}-name-hint">{player.join.nameHint}</p>
		<p class="err" id="{id}-name-err" aria-live="polite">{nameError ?? ''}</p>
		{#if gone}<a class="back" href="/">{player.removedLink}</a>{/if}
	</div>

	<Button type="submit" size="lg" disabled={busy} aria-busy={busy}>
		{busy ? player.join.submitting : player.join.submit}
	</Button>
</form>

<style>
	.join {
		display: grid;
		gap: var(--space-4);
		inline-size: 100%;
		max-inline-size: 26rem;
	}

	.game {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 800;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-ice);
	}

	.field {
		display: grid;
		gap: var(--space-1);
	}

	label {
		font-weight: 650;
		color: var(--color-tungsten);
	}

	input {
		inline-size: 100%;
		min-block-size: 3.5rem;
		padding: 0.5em 0.8em;
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
		color: var(--color-tungsten);
		font: inherit;
		font-size: var(--text-lg);
	}

	input.code {
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 800;
		letter-spacing: 0.3em;
		text-transform: uppercase;
	}

	input[aria-invalid='true'] {
		border-color: var(--color-bad);
	}

	input:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}

	.back {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		color: var(--color-tungsten);
		font-weight: 650;
	}

	.hint {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-dust);
	}

	.err {
		min-block-size: 0;
		margin: 0;
		color: var(--color-bad);
		font-weight: 650;
	}

	.err:not(:empty)::before {
		content: '⚠ ';
	}
</style>
