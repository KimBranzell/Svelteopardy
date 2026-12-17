<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { errorText, player } from '$lib/strings.ts';
	import Button from '$lib/ui/Button.svelte';
	import { uid } from '$lib/ui/uid.ts';
	import { clampWager, parseAmount, quickAmounts } from './wager.ts';

	interface Props {
		kind: 'wager' | 'finalWager';
		min: number;
		max: number;
		/** Final only: the wager the server already holds (null = none yet). */
		current?: number | null;
		/** Final only. */
		category?: string | null;
	}

	let { kind, min, max, current = null, category = null }: Props = $props();

	const session = getSession();
	const id = uid('wager');
	const w = player.wager;
	const isFinal = $derived(kind === 'finalWager');

	// The server copy only seeds the field once; typing is never overwritten afterwards.
	let value = $state(untrack(() => (current === null ? '' : String(current))));
	let busy = $state(false);
	let error = $state<string | null>(null);
	// Quick picks change the field silently: say so (polite status, focus stays put).
	let picked = $state<number | null>(null);
	let headingEl = $state<HTMLHeadingElement>();
	const quick = $derived(quickAmounts(min, max));

	onMount(() => headingEl?.focus({ preventScroll: true }));

	function pick(n: number) {
		const v = clampWager(n, min, max);
		value = String(v);
		picked = v;
		error = null;
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		const amount = parseAmount(value);
		if (amount === null || amount < min || amount > max) {
			error = w.invalid(min, max);
			return;
		}
		if (session.status !== 'online') {
			error = w.offline;
			return;
		}
		busy = true;
		error = null;
		try {
			await session.call(isFinal ? 'player:finalWager' : 'player:wager', { amount });
			value = String(amount);
			picked = null;
		} catch (err) {
			error = errorText(err as ErrorCode);
		} finally {
			busy = false;
		}
	}
</script>

<section class="wager" aria-labelledby="{id}-h">
	<h2 id="{id}-h" tabindex="-1" bind:this={headingEl}>{isFinal ? w.finalTitle : w.title}</h2>
	{#if isFinal && category}<p class="cat">{w.finalCategory(category)}</p>{/if}

	<form onsubmit={submit} novalidate>
		<div class="field">
			<label for="{id}-n">{w.label}</label>
			<input
				id="{id}-n"
				type="text"
				inputmode="numeric"
				pattern="[0-9]*"
				autocomplete="off"
				enterkeyhint="send"
				bind:value
				aria-invalid={error ? 'true' : undefined}
				aria-describedby="{id}-b{error ? ` ${id}-e` : ''}"
				oninput={() => {
					error = null;
					picked = null;
				}}
			/>
			<p class="bounds" id="{id}-b">{w.bounds(min, max)}</p>
		</div>

		<div class="quick" role="group" aria-label={w.quickLabel}>
			<button type="button" onclick={() => pick(quick.min)}>{w.min}</button>
			<button type="button" onclick={() => pick(quick.half)}>{w.half}</button>
			<button type="button" onclick={() => pick(quick.all)}>{w.all}</button>
		</div>

		<p class="err" id="{id}-e" role="alert">{error ?? ''}</p>

		<Button type="submit" size="lg" aria-disabled={busy ? 'true' : undefined} aria-busy={busy}>
			{busy ? w.submitting : isFinal && current !== null ? w.change : w.submit}
		</Button>
	</form>

	<p class="ok" role="status">
		{#if picked !== null}{w.picked(picked)}{:else if isFinal && current !== null}{w.finalSet(
				current
			)}{/if}
	</p>
</section>

<style>
	.wager {
		display: grid;
		align-content: start;
		gap: var(--space-3);
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 800;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text);
	}

	h2:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.cat {
		margin: 0;
		font-weight: 650;
		color: var(--color-ice);
	}

	form {
		display: grid;
		gap: var(--space-3);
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
		min-block-size: 4rem;
		padding: 0.4em 0.8em;
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
		color: var(--color-tungsten);
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 800;
		font-variant-numeric: tabular-nums lining-nums;
	}

	input[aria-invalid='true'] {
		border-color: var(--color-bad);
	}

	input:focus-visible,
	.quick button:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}

	.bounds {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.quick {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-2);
	}

	.quick button {
		min-block-size: 3.25rem;
		padding: 0.4em 0.5em;
		border: 2px solid var(--color-velvet-edge);
		border-radius: var(--radius-m);
		background: var(--color-velvet);
		color: var(--color-tungsten);
		font: inherit;
		font-weight: 650;
		touch-action: manipulation;
	}

	.quick button:active {
		background: var(--color-velvet-lit);
	}

	.err {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 650;
	}

	.err:not(:empty)::before {
		content: '⚠ ';
	}

	.ok {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-ok);
		font-weight: 650;
	}

	.ok:not(:empty)::before {
		content: '✓ ';
	}

	@media (forced-colors: active) {
		.quick button,
		input {
			border-color: ButtonText;
		}
	}
</style>
