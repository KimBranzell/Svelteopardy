<script lang="ts">
	import { host, errorText } from '../strings.ts';
	import type { ErrorCode } from '../game/types.ts';
	import Button from '../ui/Button.svelte';
	import Qr from '../ui/Qr.svelte';
	import Dialog from './Dialog.svelte';
	import Confirm from './Confirm.svelte';

	interface Props {
		base: string;
		local: boolean;
		finished: boolean;
		/** The board is showing, so the round can be ended. */
		canEndRound: boolean;
		onendround: () => void;
		call: (event: string, payload?: unknown) => Promise<object>;
		onsound: () => void;
		onend: () => void;
		/** Disconnects every other host device (loopback only). */
		onrevoke: () => Promise<void>;
	}
	let { base, local, finished, canEndRound, onendround, call, onsound, onend, onrevoke }: Props =
		$props();

	let dialog = $state<Dialog>();
	let endConfirm = $state<Confirm>();
	let quitConfirm = $state<Confirm>();
	let endRoundConfirm = $state<Confirm>();
	let revokeConfirm = $state<Confirm>();
	let notice = $state<string | null>(null);
	let pairPath = $state<string | null>(null);
	let error = $state<string | null>(null);
	let quitting = $state(false);

	export function show() {
		error = null;
		notice = null;
		dialog?.show();
	}

	let working = $state(false);

	async function pair() {
		if (working) return;
		working = true;
		error = null;
		try {
			const res = (await call('host:pair')) as { path: string };
			pairPath = res.path;
		} catch (e) {
			pairPath = null;
			error = errorText(e as ErrorCode);
		} finally {
			working = false;
		}
	}

	async function revoke() {
		if (working) return;
		working = true;
		error = null;
		notice = null;
		try {
			await onrevoke();
			pairPath = null;
			notice = host.menu.revoked;
		} catch (e) {
			error = errorText(e as ErrorCode);
		} finally {
			working = false;
			dialog?.show();
		}
	}

	async function quit() {
		try {
			await call('host:quit');
			quitting = true;
		} catch (e) {
			error = errorText(e as ErrorCode);
			dialog?.show();
		}
	}

	const pairUrl = $derived(pairPath ? `${base}${pairPath}` : null);
</script>

<Dialog bind:this={dialog} title={host.menu.title} onclose={() => (pairPath = null)}>
	<section class="blk">
		<h3>{host.menu.pair}</h3>
		{#if pairUrl}
			<p>{host.menu.pairHelp}</p>
			<Qr text={pairUrl} label={host.menu.pairLabel(pairUrl)} />
			<div>
				<Button variant="secondary" disabled={working} onclick={pair}>{host.menu.pairNew}</Button>
			</div>
		{:else}
			<div>
				<Button variant="secondary" disabled={working} onclick={pair}>{host.menu.pair}</Button>
			</div>
		{/if}
	</section>
	{#if local}
		<section class="blk">
			<h3>{host.menu.revoke}</h3>
			<p>{host.menu.revokeHelp}</p>
			<div>
				<Button
					variant="secondary"
					disabled={working}
					onclick={() => {
						dialog?.close();
						revokeConfirm?.show();
					}}>{host.menu.revoke}</Button
				>
			</div>
		</section>
	{/if}
	<section class="blk">
		<Button
			variant="secondary"
			onclick={() => {
				dialog?.close();
				onsound();
			}}>{host.menu.sound}</Button
		>
	</section>
	<div class="row">
		{#if canEndRound}
			<Button
				variant="danger"
				onclick={() => {
					dialog?.close();
					endRoundConfirm?.show();
				}}>{host.round.endRound}</Button
			>
		{/if}
		{#if !finished}
			<Button
				variant="danger"
				onclick={() => {
					dialog?.close();
					endConfirm?.show();
				}}>{host.menu.end}</Button
			>
		{/if}
		{#if local}
			<Button
				variant="danger"
				onclick={() => {
					dialog?.close();
					quitConfirm?.show();
				}}>{host.menu.quit}</Button
			>
		{/if}
		<Button variant="ghost" onclick={() => dialog?.close()}>{host.menu.close}</Button>
	</div>
	<p class="err" class:ok={!error && notice} aria-live="polite">{error ?? notice ?? ''}</p>
</Dialog>

<Confirm
	bind:this={endConfirm}
	title={host.menu.end}
	text={host.menu.endConfirm}
	confirmLabel={host.menu.confirmYes}
	onconfirm={onend}
/>
<Confirm
	bind:this={endRoundConfirm}
	title={host.round.endRound}
	text={host.round.endRoundConfirm}
	confirmLabel={host.round.endRoundYes}
	onconfirm={onendround}
/>
<Confirm
	bind:this={revokeConfirm}
	title={host.menu.revoke}
	text={host.menu.revokeConfirm}
	confirmLabel={host.menu.confirmYes}
	onconfirm={revoke}
/>
<Confirm
	bind:this={quitConfirm}
	title={host.menu.quit}
	text={host.menu.quitConfirm}
	confirmLabel={host.menu.confirmYes}
	onconfirm={quit}
/>
{#if quitting}
	<p class="sr-only" role="status">{host.quitting}</p>
{/if}

<style>
	.blk {
		display: grid;
		gap: var(--space-3);
		justify-items: start;
	}

	h3 {
		margin: 0;
		font-size: var(--text-lg);
	}

	p {
		margin: 0;
		color: var(--color-dust);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}

	.err {
		min-block-size: 1.5em;
		color: var(--color-bad);
		font-weight: 600;
	}

	.err.ok {
		color: var(--color-ok);
	}
</style>
