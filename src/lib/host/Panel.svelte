<script lang="ts">
	import type { Action } from '../game/types.ts';
	import type { HostView } from '../game/view.ts';
	import { judge } from '../client/keymap.ts';
	import { host } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import Countdown from '../ui/Countdown.svelte';
	import { tick } from 'svelte';
	import FinalPanel from './FinalPanel.svelte';
	import RoundBreak from './RoundBreak.svelte';
	import WagerPanel from './WagerPanel.svelte';

	interface Props {
		view: HostView;
		offset: number;
		pending: number | null;
		error: string | null;
		busy: boolean;
		onact: (a: Action) => void;
	}
	let { view, offset, pending, error, busy, onact }: Props = $props();

	const nameOf = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? '';
	const phase = $derived(view.phase);
	const off = $derived(busy ? 'true' : undefined);
	const answeringName = $derived(nameOf(view.answeringPlayerId));
	const lockedNames = $derived(view.lockedOut.map(nameOf).filter(Boolean));
	const fmt = new Intl.NumberFormat('sv-SE');
	const leaders = $derived.by(() => {
		const top = Math.max(...view.players.map((p) => p.score));
		return view.players.filter((p) => p.score === top).map((p) => p.name);
	});
	const headline = $derived.by(() => {
		switch (phase) {
			case 'answering':
				return `${answeringName} ${host.phase.answering}`;
			case 'wagerAnswering':
				return `${answeringName} ${host.phase.wagerAnswering}`;
			case 'revealed':
				return view.correctPlayerId
					? host.panel.correctBy(nameOf(view.correctPlayerId))
					: view.timedOut
						? host.panel.timeUp
						: host.panel.nobody;
			case 'board':
				return view.controlId ? host.round.controls(nameOf(view.controlId)) : host.phase.board;
			default:
				return host.phase[phase as keyof typeof host.phase];
		}
	});
	const inFinal = $derived(phase.startsWith('final'));
	const judging = $derived(phase === 'answering' || phase === 'wagerAnswering');
	const roundLabel = $derived(
		view.roundCount > 1 && !inFinal && phase !== 'finished' && phase !== 'lobby'
			? host.round.label(view.round + 1, view.roundCount)
			: null
	);
	let root = $state<HTMLElement>();
	let heading = $state<HTMLElement>();
	// Focus never falls to <body> when a step changes: it lands on the primary action of the new
	// step, or on the panel heading when the step has none (phase text is announced separately).
	const focusKey = $derived(
		`${phase}|${view.final?.reveal?.playerId ?? ''}|${view.final?.reveal?.correct ?? ''}`
	);
	$effect(() => {
		void focusKey;
		tick().then(() => {
			if (document.querySelector('dialog[open]')) return; // a dialog keeps its own focus
			(root?.querySelector<HTMLElement>('[data-primary]') ?? heading)?.focus();
		});
	});
	// The deadline mirrors server state; totalMs is only the ring's scale.
	const total = $derived(phase === 'answering' ? view.settings.answerMs : view.settings.buzzMs);
</script>

<section class="panel" aria-label={host.panel.label} bind:this={root}>
	{#if roundLabel}<p class="label">{roundLabel}</p>{/if}
	<p class="phase" role="status" tabindex="-1" bind:this={heading}>{headline}</p>

	{#if view.clue && phase !== 'board' && phase !== 'finished' && phase !== 'intermission'}
		<p class="meta">
			{view.clue.category} <span aria-hidden="true">·</span>
			<span class="val">{view.clue.value}</span>
		</p>
		<div class="qa">
			<p class="label">{host.panel.question}</p>
			<p class="question">{view.clue.question}</p>
			<p class="label">{host.panel.answer}</p>
			<p class="answer">{view.clue.answer}</p>
		</div>
	{/if}

	{#if phase === 'wager' || phase === 'wagerAnswering'}
		<WagerPanel {view} {busy} {onact} />
	{/if}
	{#if phase === 'intermission'}
		<RoundBreak {view} {busy} {onact} />
	{/if}
	{#if inFinal}
		<FinalPanel {view} {offset} {busy} {onact} />
	{/if}

	{#if phase === 'open' || phase === 'answering'}
		<div class="timer">
			<Countdown deadline={view.deadline} {offset} totalMs={total} />
			<div>
				<p class="label">{phase === 'open' ? host.panel.buzzWindow : host.panel.answerWindow}</p>
				{#if lockedNames.length}
					<p class="locked">{host.panel.lockedOut}: {lockedNames.join(', ')}</p>
				{/if}
			</div>
		</div>
	{/if}

	{#if phase === 'board'}
		<p class="hint">
			{pending ? host.panel.pending(pending) : host.panel.pickHint}
		</p>
	{/if}

	{#if phase === 'finished'}
		<ol class="final">
			{#each [...view.players].sort((a, b) => b.score - a.score) as p (p.id)}
				<li><span>{p.name}</span> <strong>{fmt.format(p.score)}</strong></li>
			{/each}
		</ol>
		<p class="hint">{host.panel.winner(leaders.join(', '))}</p>
	{/if}

	<div class="actions">
		{#if phase === 'reading'}
			<Button
				size="lg"
				data-primary
				aria-disabled={off}
				aria-keyshortcuts="Space"
				onclick={() => onact({ type: 'openBuzzers' })}
			>
				{host.panel.openBuzzers} <kbd aria-hidden="true">{host.panel.keys.openBuzzers}</kbd>
			</Button>
		{/if}
		{#if judging}
			<div class="judge">
				<Button
					size="lg"
					class="right"
					data-primary
					aria-keyshortcuts="R"
					aria-disabled={busy ? 'true' : undefined}
					onclick={() => onact(judge(view, true))}
				>
					{host.panel.correct} <kbd aria-hidden="true">{host.panel.keys.correct}</kbd>
				</Button>
				<Button
					size="lg"
					variant="danger"
					aria-keyshortcuts="F"
					aria-disabled={busy ? 'true' : undefined}
					onclick={() => onact(judge(view, false))}
				>
					{host.panel.wrong} <kbd aria-hidden="true">{host.panel.keys.wrong}</kbd>
				</Button>
			</div>
		{/if}
		{#if phase === 'reading' || phase === 'open' || judging || phase === 'wager'}
			<Button
				variant="secondary"
				aria-keyshortcuts="Escape"
				aria-disabled={off}
				onclick={() => onact({ type: 'reveal' })}
			>
				{host.panel.reveal} <kbd aria-hidden="true">{host.panel.keys.reveal}</kbd>
			</Button>
		{/if}
		{#if phase === 'revealed'}
			<Button
				size="lg"
				data-primary
				aria-keyshortcuts="Escape"
				aria-disabled={off}
				onclick={() => onact({ type: 'backToBoard' })}
			>
				{host.panel.back} <kbd aria-hidden="true">{host.panel.keys.back}</kbd>
			</Button>
		{/if}
		{#if phase !== 'finished'}
			<Button
				variant="ghost"
				aria-keyshortcuts="Z"
				aria-disabled={busy || !view.canUndo ? 'true' : undefined}
				onclick={() => view.canUndo && onact({ type: 'undo' })}
			>
				{inFinal ? host.panel.undoFinal : host.panel.undo}
				<kbd aria-hidden="true">{host.panel.keys.undo}</kbd>
			</Button>
		{/if}
	</div>

	<p class="error" aria-live="polite">{error ?? ''}</p>
</section>

<style>
	.panel {
		display: grid;
		align-content: start;
		gap: var(--space-3);
		padding: var(--space-5);
		border: 1px solid rgb(255 160 180 / 0.25);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.phase:focus-visible {
		outline: none;
	}

	.phase {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		line-height: 1.05;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text-soft);
	}

	.meta {
		margin: 0;
		color: var(--color-dust);
		font-weight: 600;
	}

	.val {
		font-family: var(--font-display);
		font-weight: 800;
		font-size: var(--text-lg);
		color: var(--color-tungsten);
	}

	.qa {
		display: grid;
		gap: var(--space-1);
	}

	.label {
		margin: 0;
		font-size: var(--text-xs);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.question {
		margin: 0 0 var(--space-2);
		font-size: var(--text-lg);
		line-height: 1.3;
		text-wrap: pretty;
	}

	.answer {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-ice);
		background: rgb(127 227 240 / 0.08);
		font-size: var(--text-lg);
		font-weight: 650;
	}

	.timer {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		--countdown-size: 5rem;
	}

	.locked {
		margin: var(--space-1) 0 0;
		color: var(--color-bad);
		font-size: var(--text-sm);
	}

	.hint {
		margin: 0;
		color: var(--color-dust);
	}

	.actions {
		display: grid;
		gap: var(--space-2);
		margin-block-start: var(--space-2);
	}

	.judge {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	:global(.btn.right) {
		background: var(--color-ok);
		color: var(--color-night);
	}

	kbd {
		padding: 0.05em 0.5em;
		border: 1px solid currentColor;
		border-radius: var(--radius-s);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		opacity: 0.85;
	}

	.final {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.final li {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 750;
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	@media (max-width: 52rem) {
		.panel {
			padding: var(--space-4);
			border-radius: var(--radius-l) var(--radius-l) 0 0;
			gap: var(--space-2);
		}

		.phase {
			font-size: var(--text-lg);
		}
	}
</style>
