<script lang="ts">
	import type { Action } from '../game/types.ts';
	import type { HostView } from '../game/view.ts';
	import { host } from '../strings.ts';
	import Button from '../ui/Button.svelte';

	interface Props {
		view: HostView;
		busy: boolean;
		onact: (a: Action) => void;
	}
	let { view, busy, onact }: Props = $props();

	const fmt = new Intl.NumberFormat('sv-SE');
	const sorted = $derived([...view.players].sort((a, b) => b.score - a.score));
</script>

<div class="break">
	<h2>{host.round.done(view.round + 1)}</h2>
	<p class="label">{host.round.standings}</p>
	<ol>
		{#each sorted as p (p.id)}
			<li><span>{p.name}</span> <strong>{fmt.format(p.score)}</strong></li>
		{/each}
	</ol>
	<Button
		size="lg"
		data-primary
		aria-disabled={busy ? 'true' : undefined}
		onclick={() => onact({ type: 'nextRound' })}>{host.round.startRound(view.round + 2)}</Button
	>
</div>

<style>
	.break {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		margin: 0;
		font-size: var(--text-xl);
		color: var(--color-tungsten);
	}

	.label {
		margin: 0;
		font-size: var(--text-xs);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	ol {
		display: grid;
		gap: var(--space-1);
		margin: 0 0 var(--space-2);
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 750;
	}
</style>
