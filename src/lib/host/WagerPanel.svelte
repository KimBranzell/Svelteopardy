<script lang="ts">
	import type { Action } from '../game/types.ts';
	import type { HostView } from '../game/view.ts';
	import { MIN_WAGER } from '../game/constants.ts';
	import { host } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';

	interface Props {
		view: HostView;
		busy: boolean;
		onact: (a: Action) => void;
	}
	let { view, busy, onact }: Props = $props();

	const id = uid('wager');
	const w = $derived(view.wager);
	const name = $derived(view.players.find((p) => p.id === w?.playerId)?.name ?? '');
	// Same rule as the server: min 5, max = max(score, highest value of the round).
	const bounds = $derived.by(() => {
		const score = view.players.find((p) => p.id === w?.playerId)?.score ?? 0;
		return { min: MIN_WAGER, max: Math.max(score, ...view.board.values) };
	});

	let value = $state('');
	let invalid = $state(false);

	function submit() {
		if (busy || !w) return;
		const n = Number(value.trim().replace(/\s/g, ''));
		if (!Number.isInteger(n) || n < bounds.min || n > bounds.max) {
			invalid = true;
			return;
		}
		invalid = false;
		onact({ type: 'wager', playerId: w.playerId, amount: n });
	}
</script>

{#if w && view.phase === 'wager'}
	<div class="wager">
		<h2>{host.wager.title(name)}</h2>
		<p class="bounds">{host.wager.bounds(bounds.min, bounds.max)}</p>
		<p class="waiting">{host.wager.waiting}</p>
		<form
			onsubmit={(e) => {
				e.preventDefault();
				submit();
			}}
		>
			<label for="{id}-n">{host.wager.label}</label>
			<input
				id="{id}-n"
				type="text"
				inputmode="numeric"
				autocomplete="off"
				data-primary
				bind:value
				aria-invalid={invalid ? 'true' : undefined}
				aria-describedby="{id}-h {id}-e"
				oninput={() => (invalid = false)}
			/>
			<p id="{id}-h" class="hint">{host.wager.hint(bounds.min, bounds.max)}</p>
			<p id="{id}-e" class="err" aria-live="polite">
				{invalid ? host.wager.invalid(bounds.min, bounds.max) : ''}
			</p>
			<Button size="lg" type="submit" aria-disabled={busy ? 'true' : undefined}
				>{host.wager.set}</Button
			>
		</form>
	</div>
{:else if w && view.phase === 'wagerAnswering'}
	<p class="amount">{host.wager.amount(w.amount ?? 0)}</p>
	<p class="hint">{host.wager.answeringHint}</p>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: var(--text-lg);
	}

	.wager,
	form {
		display: grid;
		gap: var(--space-2);
	}

	.bounds {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 750;
		color: var(--color-tungsten);
	}

	.waiting,
	.hint {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	label {
		font-weight: 600;
	}

	input {
		min-block-size: 3rem;
		padding: 0 var(--space-3);
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-night);
		color: var(--color-tungsten);
		font: inherit;
		font-size: var(--text-lg);
	}

	input[aria-invalid='true'] {
		border-color: var(--color-bad);
	}

	.err {
		min-block-size: 1.25em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	.amount {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		color: var(--color-ice);
	}
</style>
