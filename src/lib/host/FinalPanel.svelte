<script lang="ts">
	import type { Action } from '../game/types.ts';
	import type { HostView } from '../game/view.ts';
	import { FINAL_ANSWER_MS } from '../game/constants.ts';
	import { judge } from '../client/keymap.ts';
	import { host } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import Countdown from '../ui/Countdown.svelte';

	interface Props {
		view: HostView;
		offset: number;
		busy: boolean;
		onact: (a: Action) => void;
	}
	let { view, offset, busy, onact }: Props = $props();

	const fmt = new Intl.NumberFormat('sv-SE');
	const f = $derived(view.final);
	const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '';
	// The server fixes the finalists when wagering opens; before that, scores above 0 are only a hint.
	const eligible = $derived(
		view.phase === 'finalCategory'
			? view.players.filter((p) => p.score > 0)
			: view.players.filter((p) => view.finalPlayers.includes(p.id))
	);
	const missing = $derived(eligible.filter((p) => !(p.id in view.finalWagers)));
	const reveal = $derived(f?.reveal ?? null);
	const step = $derived(reveal ? view.finalOrder.indexOf(reveal.playerId) : -1);
	const last = $derived(step >= 0 && step === view.finalOrder.length - 1);
	const disabled = $derived(busy ? 'true' : undefined);
</script>

{#if f}
	{#if view.phase === 'finalCategory'}
		<div class="blk">
			<p class="label">{host.final.category}</p>
			<h2>{f.category}</h2>
			{#if f.question}
				<p class="label">{host.panel.question}</p>
				<p class="ca">{f.question}</p>
				<p class="label">{host.panel.answer}</p>
				<p class="ca">{f.answer}</p>
			{/if}
			{#if eligible.length === 0}<p class="hint">{host.final.nobodyEligible}</p>{/if}
			<Button
				size="lg"
				data-primary
				aria-disabled={disabled}
				onclick={() => onact({ type: 'finalNext' })}>{host.final.toWagers}</Button
			>
		</div>
	{:else if view.phase === 'finalWagering'}
		<div class="blk">
			<ul class="rows">
				{#each eligible as p (p.id)}
					{@const amount = view.finalWagers[p.id]}
					<li>
						<span>{p.name}</span>
						{#if amount === undefined}
							<span class="wait">{host.final.notWagered}</span>
						{:else}
							<strong aria-hidden="true">{fmt.format(amount)}</strong>
							<span class="sr-only">{host.final.wageredAmount(amount)}</span>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="hint">
				{missing.length === 0 ? host.final.everyone : host.final.missing(missing.length)}
			</p>
			<Button
				size="lg"
				data-primary
				variant={missing.length === 0 ? 'primary' : 'secondary'}
				aria-disabled={disabled}
				onclick={() => onact({ type: 'finalNext' })}
			>
				{missing.length === 0 ? host.final.next : host.final.nextAnyway}
			</Button>
		</div>
	{:else if view.phase === 'finalAnswering'}
		<div class="blk">
			<div class="timer">
				<Countdown deadline={view.deadline} {offset} totalMs={FINAL_ANSWER_MS} />
				<p class="label">{host.panel.answerWindow}</p>
			</div>
			<ul class="rows">
				{#each eligible as p (p.id)}
					{@const text = view.finalAnswers[p.id] ?? ''}
					<li>
						<span>{p.name}</span>
						{#if text === ''}
							<span class="wait">{host.final.noAnswerYet}</span>
						{:else}
							<span class="ans">{text}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{:else if view.phase === 'finalReveal' && reveal}
		<div class="blk">
			<p class="label">{host.final.revealOf(step + 1, view.finalOrder.length)}</p>
			<h2>{host.final.answerOf(nameOf(reveal.playerId))}</h2>
			<p class="given" class:empty={!reveal.answer}>{reveal.answer || host.final.emptyAnswer}</p>
			{#if f.answer}
				<p class="label">{host.final.correctAnswer}</p>
				<p class="ca">{f.answer}</p>
			{/if}
			<p class="wager">{host.final.wagerOf(reveal.wager ?? 0)}</p>
			{#if reveal.correct === null}
				<div class="judge">
					<Button
						size="lg"
						class="right"
						data-primary
						aria-keyshortcuts="R"
						aria-disabled={disabled}
						onclick={() => onact(judge(view, true))}
					>
						{host.panel.correct} <kbd aria-hidden="true">{host.panel.keys.correct}</kbd>
					</Button>
					<Button
						size="lg"
						variant="danger"
						aria-keyshortcuts="F"
						aria-disabled={disabled}
						onclick={() => onact(judge(view, false))}
					>
						{host.panel.wrong} <kbd aria-hidden="true">{host.panel.keys.wrong}</kbd>
					</Button>
				</div>
			{:else}
				<p class="verdict" role="status">{host.final.judged(reveal.correct)}</p>
				<Button
					size="lg"
					data-primary
					aria-disabled={disabled}
					onclick={() => onact({ type: 'finalNext' })}
				>
					{last ? host.final.toEnd : host.final.nextPlayer}
				</Button>
			{/if}
			<p class="hint">{host.final.undoNote}</p>
		</div>
	{/if}
{/if}

<style>
	.blk {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		margin: 0;
		font-size: var(--text-xl);
		color: var(--color-tungsten);
		overflow-wrap: anywhere;
	}

	.label {
		margin: 0;
		font-size: var(--text-xs);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.hint {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-dust);
	}

	.timer {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		--countdown-size: 5rem;
	}

	.rows {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.rows li {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 750;
	}

	.rows .ans {
		font-family: var(--font-body);
		font-weight: 500;
		font-size: var(--text-md);
		text-align: end;
		overflow-wrap: anywhere;
	}

	.wait {
		font-family: var(--font-body);
		font-weight: 400;
		font-size: var(--text-sm);
		color: var(--color-dust);
	}

	.given {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-ice);
		background: rgb(127 227 240 / 0.08);
		font-size: var(--text-lg);
		font-weight: 650;
		overflow-wrap: anywhere;
	}

	.given.empty {
		color: var(--color-dust);
		font-weight: 400;
	}

	.ca {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.wager {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 800;
		color: var(--color-tungsten);
	}

	.verdict {
		margin: 0;
		font-weight: 700;
		color: var(--color-ice);
	}

	.judge {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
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
</style>
