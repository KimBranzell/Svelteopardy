<script lang="ts">
	import type { HostView } from '../game/view.ts';
	import type { PlayOptions } from '../game/types.ts';
	import { MIN_PLAYERS } from '../game/constants.ts';
	import type { LanInfo } from '../client/lan.ts';
	import { host, ui } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import Qr from '../ui/Qr.svelte';
	import { uid } from '../ui/uid.ts';

	interface Props {
		view: HostView;
		lan: LanInfo;
		onchoose: (url: string) => void;
		onstart: (options: PlayOptions) => void;
		onremove: (id: string, name: string) => void;
		busy: boolean;
	}
	let { view, lan, onchoose, onstart, onremove, busy }: Props = $props();

	const id = uid('lobby');
	const playerUrl = $derived(`${lan.base}/${view.code}`);
	const tvUrl = $derived(`${lan.base}/tv/${view.code}`);
	const canStart = $derived(view.players.length >= MIN_PLAYERS);

	// Everything the board offers is on by default; the host opts out.
	let twoRounds = $state<boolean | null>(null);
	let withFinal = $state<boolean | null>(null);
	const rounds2 = $derived(view.available.rounds2 && (twoRounds ?? true));
	const final = $derived(view.available.final && (withFinal ?? true));
</script>

<section class="lobby" aria-labelledby="{id}-h">
	<h2 id="{id}-h" class="sr-only">{host.lobby.title}</h2>

	<div class="join">
		<p class="eyebrow">{host.lobby.code}</p>
		<!-- aria-label is ignored on a plain <p>; spaced letters make screen readers spell the code. -->
		<p class="code">
			<span aria-hidden="true">{view.code}</span><span class="sr-only"
				>{view.code.split('').join(' ')}</span
			>
		</p>

		{#if lan.urls.length > 1}
			<fieldset class="nets">
				<legend>{host.lan.which}</legend>
				{#each lan.urls as url (url)}
					<label class="net">
						<input
							type="radio"
							name="{id}-net"
							value={url}
							checked={url === lan.base}
							onchange={() => onchoose(url)}
						/>
						<span>{url.replace(/^https?:\/\//, '')}</span>
					</label>
				{/each}
			</fieldset>
		{/if}
		{#if lan.fallback}
			<p class="hint" role="note">{host.lan.offline}</p>
		{/if}

		<div class="qrs">
			<div class="qrbox" style:--qr-size="clamp(9rem, 20vw, 15rem)">
				<h3>{host.lobby.playersQr}</h3>
				<Qr text={playerUrl} label={host.lobby.playersLabel(playerUrl)} />
			</div>
			<div class="qrbox" style:--qr-size="clamp(7rem, 12vw, 10rem)">
				<h3>{host.lobby.tvTitle}</h3>
				<Qr text={tvUrl} label={host.lobby.tvLabel(tvUrl)} />
				<a href={tvUrl} target="_blank" rel="noopener">{host.lobby.tvLink}</a>
			</div>
		</div>
	</div>

	<div class="roster">
		<h3>{host.lobby.players(view.players.length)}</h3>
		{#if view.players.length === 0}
			<p class="empty">{host.lobby.empty}</p>
		{:else}
			<ul>
				{#each view.players as p (p.id)}
					<li class:offline={!p.connected}>
						<span class="pname">{p.name}</span>
						{#if !p.connected}<span class="off">{ui.scoreline.disconnected}</span>{/if}
						<Button
							variant="ghost"
							disabled={busy}
							aria-label={host.lobby.remove(p.name)}
							onclick={() => onremove(p.id, p.name)}>{host.lobby.removeShort}</Button
						>
					</li>
				{/each}
			</ul>
		{/if}
		<fieldset class="opts">
			<legend>{host.lobby.options}</legend>
			<label class="opt">
				<input
					type="radio"
					name="{id}-rounds"
					checked={!rounds2}
					onchange={() => (twoRounds = false)}
				/>
				<span>{host.lobby.oneRound}</span>
			</label>
			<label class="opt">
				<input
					type="radio"
					name="{id}-rounds"
					checked={rounds2}
					disabled={!view.available.rounds2}
					aria-describedby={view.available.rounds2 ? undefined : `${id}-r2`}
					onchange={() => (twoRounds = true)}
				/>
				<span>{host.lobby.twoRounds}</span>
			</label>
			{#if !view.available.rounds2}<p id="{id}-r2" class="why">{host.lobby.noRound2}</p>{/if}
			<label class="opt">
				<input
					type="checkbox"
					checked={final}
					disabled={!view.available.final}
					aria-describedby={view.available.final ? undefined : `${id}-fin`}
					onchange={(e) => (withFinal = e.currentTarget.checked)}
				/>
				<span>{host.lobby.withFinal}</span>
			</label>
			{#if !view.available.final}<p id="{id}-fin" class="why">{host.lobby.noFinal}</p>{/if}
		</fieldset>
		<p class="status" role="status">{canStart ? host.lobby.ready : host.lobby.needTwo}</p>
		<Button
			size="lg"
			disabled={!canStart || busy}
			onclick={() => onstart({ rounds: rounds2 ? 2 : 1, final })}>{host.lobby.startGame}</Button
		>
	</div>
</section>

<style>
	.lobby {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: var(--space-7);
		align-items: start;
	}

	.join {
		display: grid;
		gap: var(--space-4);
		justify-items: start;
	}

	.eyebrow {
		margin: 0;
		font-size: var(--text-sm);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.code {
		margin: -0.5rem 0 0;
		font-family: var(--font-display);
		font-weight: 850;
		font-size: clamp(4.5rem, 12vw, 9rem);
		line-height: 0.9;
		letter-spacing: 0.12em;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text);
	}

	.nets {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
	}

	legend {
		padding-inline: var(--space-2);
		font-weight: 600;
	}

	.net {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: var(--target-min);
		cursor: pointer;
	}

	.opts {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
	}

	.opt {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: var(--target-min);
		cursor: pointer;
	}

	.opt:has(input:disabled) {
		color: var(--color-faint);
		cursor: default;
	}

	.why {
		margin: 0;
		padding-inline-start: calc(1.25rem + var(--space-3));
		font-size: var(--text-sm);
		color: var(--color-dust);
	}

	.net input,
	.opt input {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		accent-color: var(--color-ice);
	}

	.hint {
		margin: 0;
		max-inline-size: 32rem;
		padding: var(--space-3) var(--space-4);
		border-inline-start: 4px solid var(--color-wait);
		background: rgb(255 197 102 / 0.08);
		color: var(--color-tungsten);
	}

	.qrs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
		align-items: flex-start;
	}

	.qrbox {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
	}

	h3 {
		margin: 0;
		font-size: var(--text-lg);
	}

	.qrbox a {
		color: var(--color-ice);
		min-block-size: var(--target-min);
		display: inline-flex;
		align-items: center;
	}

	.roster {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-5);
		border: 1px solid rgb(255 160 180 / 0.25);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	.roster ul {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.roster li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding-inline-start: var(--space-4);
		border-radius: var(--radius-m);
		background: rgb(255 233 207 / 0.06);
	}

	.pname {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: 750;
		letter-spacing: 0.03em;
	}

	.off {
		color: var(--color-faint);
		font-size: var(--text-sm);
	}

	.empty,
	.status {
		margin: 0;
		color: var(--color-dust);
	}

	@media (max-width: 52rem) {
		.lobby {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-5);
		}
	}
</style>
