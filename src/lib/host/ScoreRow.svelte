<script lang="ts">
	import type { HostView } from '../game/view.ts';
	import { isRoundPhase } from '../game/machine.ts';
	import { host, ui, errorText } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import type { ErrorCode } from '../game/types.ts';
	import { uid } from '../ui/uid.ts';
	import Confirm from './Confirm.svelte';
	import Dialog from './Dialog.svelte';

	interface Props {
		view: HostView;
		onadjust: (playerId: string, delta: number) => Promise<void>;
		onremove: (playerId: string) => void;
		oncontrol: (playerId: string) => void;
	}
	let { view, onadjust, onremove, oncontrol }: Props = $props();

	const id = uid('score');
	const fmt = new Intl.NumberFormat('sv-SE');
	let dialog = $state<Dialog>();
	let targetId = $state<string | null>(null);
	let amount = $state('');
	let error = $state<string | null>(null);
	const target = $derived(view.players.find((p) => p.id === targetId) ?? null);
	// The server accepts setControl only in round phases.
	const canControl = $derived(isRoundPhase(view.phase));
	let confirm = $state<Confirm>();
	let removing = $state<{ id: string; name: string } | null>(null);

	function askRemove() {
		if (!target) return;
		removing = { id: target.id, name: target.name };
		dialog?.close();
		confirm?.show();
	}

	function openFor(playerId: string) {
		targetId = playerId;
		amount = '';
		error = null;
		dialog?.show();
	}

	let saving = $state(false);

	async function apply(delta: number) {
		if (!targetId || saving) return;
		saving = true;
		try {
			await onadjust(targetId, delta);
			dialog?.close();
		} catch (e) {
			error = errorText(e as ErrorCode);
		} finally {
			saving = false;
		}
	}

	function applyFree(sign: 1 | -1) {
		const n = Number(amount.trim().replace('−', '-').replace(/\s/g, ''));
		if (!Number.isInteger(n) || n === 0) {
			error = host.score.invalid;
			return;
		}
		apply(sign * Math.abs(n));
	}
</script>

<ul class="scores" aria-label={ui.scoreline.label}>
	{#each view.players as p (p.id)}
		{@const answering = p.id === view.answeringPlayerId}
		{@const correct = p.id === view.correctPlayerId}
		<li
			class="plate"
			class:lit={answering}
			class:offline={!p.connected}
			aria-current={answering || undefined}
		>
			<span class="name">{p.name}</span>
			<span class="score" class:negative={p.score < 0}>
				{fmt.format(p.score)}<span class="sr-only">{` ${ui.points}`}</span>
			</span>
			<span class="tags">
				{#if !p.connected}<span>{ui.scoreline.disconnected}</span>{/if}
				{#if answering}<span>{host.phase.answering}</span>{/if}
				{#if correct}<span>{host.score.correctTag}</span>{/if}
				{#if p.id === view.controlId && view.phase === 'board'}<span>{host.round.controlTag}</span
					>{/if}
				{#if view.lockedOut.includes(p.id) && (view.phase === 'reading' || view.phase === 'open' || view.phase === 'answering')}
					<span>{host.panel.lockedOut}</span>
				{/if}
			</span>
			<Button variant="ghost" aria-label={host.score.adjust(p.name)} onclick={() => openFor(p.id)}
				>{host.score.adjustButton}</Button
			>
		</li>
	{/each}
</ul>

<Dialog bind:this={dialog} title={target ? host.score.adjustTitle(target.name) : ''}>
	{#if target}
		<p class="cur">{host.score.current(fmt.format(target.score))}</p>
		<div class="presets">
			{#each view.board.values as v (v)}
				<Button
					variant="secondary"
					aria-label={host.score.addPreset(v)}
					disabled={saving}
					onclick={() => apply(v)}>+{v}</Button
				>
			{/each}
			{#each view.board.values as v (v)}
				<Button
					variant="secondary"
					aria-label={host.score.subPreset(v)}
					disabled={saving}
					onclick={() => apply(-v)}>−{v}</Button
				>
			{/each}
		</div>
		<div class="free">
			<label for="{id}-amt">{host.score.amount}</label>
			<input
				id="{id}-amt"
				type="text"
				inputmode="numeric"
				autocomplete="off"
				bind:value={amount}
				aria-describedby="{id}-hint {id}-err"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						applyFree(1);
					}
				}}
			/>
			<p id="{id}-hint" class="hintp">{host.score.amountHint}</p>
			<div class="row">
				<Button disabled={saving} onclick={() => applyFree(1)}>{host.score.plus}</Button>
				<Button variant="secondary" disabled={saving} onclick={() => applyFree(-1)}
					>{host.score.minus}</Button
				>
			</div>
		</div>
		<p id="{id}-err" class="err" aria-live="polite">{error ?? ''}</p>
		{#if canControl}
			<div class="row">
				{#if target.id === view.controlId}
					<p class="cur">{host.round.hasControl(target.name)}</p>
				{:else}
					<Button
						variant="secondary"
						aria-disabled={saving ? 'true' : undefined}
						onclick={() => {
							if (saving) return;
							dialog?.close();
							oncontrol(target.id);
						}}>{host.round.giveControl(target.name)}</Button
					>
				{/if}
			</div>
		{/if}
		<div class="row end">
			<Button variant="ghost" onclick={() => dialog?.close()}>{host.score.close}</Button>
			<Button
				variant="danger"
				disabled={saving}
				aria-label={host.score.removeLabel(target.name)}
				onclick={askRemove}>{host.score.remove}</Button
			>
		</div>
	{/if}
</Dialog>

<Confirm
	bind:this={confirm}
	title={removing ? host.score.removeTitle(removing.name) : ''}
	text={removing ? host.score.removeConfirm(removing.name) : ''}
	confirmLabel={host.score.remove}
	onconfirm={() => {
		if (removing) onremove(removing.id);
	}}
/>

<style>
	.scores {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.plate {
		position: relative;
		display: grid;
		grid-template-columns: auto 1fr;
		grid-template-areas:
			'name score'
			'tags tags'
			'adj adj';
		align-items: baseline;
		column-gap: var(--space-4);
		flex: 1 1 11rem;
		max-inline-size: 18rem;
		padding: var(--space-3) var(--space-3) var(--space-1);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
	}

	.plate.lit {
		border-color: var(--color-rose);
		box-shadow: var(--glow-rose);
		background: var(--color-curtain-raised);
	}

	.plate.offline {
		border-style: dashed;
		color: var(--color-faint);
	}

	.name {
		grid-area: name;
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: 750;
		letter-spacing: 0.03em;
		overflow-wrap: anywhere;
	}

	.score {
		grid-area: score;
		justify-self: end;
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 800;
		font-variant-numeric: tabular-nums lining-nums;
		text-shadow: var(--glow-text-soft);
	}

	.score.negative {
		color: var(--color-bad);
	}

	.tags {
		grid-area: tags;
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		min-block-size: 1.2em;
		font-size: var(--text-xs);
		color: var(--color-dust);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	.plate :global(.btn) {
		grid-area: adj;
		justify-self: start;
		font-size: var(--text-sm);
		padding-inline: var(--space-2);
	}

	.cur {
		margin: 0;
		color: var(--color-dust);
	}

	.presets {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.presets :global(.btn) {
		padding-inline: 0.25em;
	}

	.free {
		display: grid;
		gap: var(--space-2);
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

	.hintp {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-dust);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}

	.row.end {
		justify-content: space-between;
	}

	.err {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}
</style>
