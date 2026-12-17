<script lang="ts">
	import { onMount } from 'svelte';
	import { isLocalHostname } from '$lib/client/lan.ts';
	import { useLan } from '$lib/client/lan.svelte.ts';
	import { DEFAULT_SETTINGS } from '$lib/game/constants.ts';
	import type { TvView } from '$lib/game/view.ts';
	import { host, tv } from '$lib/strings.ts';
	import Qr from '$lib/ui/Qr.svelte';

	let { view }: { view: TvView } = $props();

	// R9: a TV reached over the LAN is on the players' network already; a TV on the
	// host machine itself (loopback) needs the LAN address from /api/info.
	let local = $state(false);
	const lan = useLan();
	onMount(() => {
		local = isLocalHostname(location.hostname);
		if (local) lan.refresh();
	});
	const base = $derived(
		local ? lan.info.base : typeof location === 'undefined' ? '' : location.origin
	);
	const url = $derived(`${base}/${view.code}`);
	const letters = $derived(view.code.split(''));
</script>

<h1 class="sr-only">{host.codeLabel(view.code)}</h1>

<div class="lobby">
	<div class="left">
		<p class="brand">{tv.brand}</p>
		<section class="codeblock">
			<p class="eyebrow">{tv.lobby.code}</p>
			<p class="code" role="img" aria-label={host.codeLabel(view.code)}>
				{#each letters as ch, i (i)}<span class="ch" aria-hidden="true">{ch}</span>{/each}
			</p>
		</section>
		<section class="join">
			{#if base}
				<div class="qr">
					<Qr text={url} label={host.lobby.playersLabel(url)} />
				</div>
			{/if}
			<div class="how">
				<p class="eyebrow">{tv.lobby.join}</p>
				<p class="sub">{tv.lobby.joinSub}</p>
				<p class="url">{url.replace(/^https?:\/\//, '')}</p>
			</div>
		</section>
	</div>

	<section class="right" aria-labelledby="tv-players">
		<h2 id="tv-players" class="eyebrow">
			{tv.lobby.players}
			<span class="count" aria-hidden="true"
				>{tv.lobby.count(view.players.length, DEFAULT_SETTINGS.maxPlayers)}</span
			>
		</h2>
		{#if view.players.length === 0}
			<p class="waiting" role="status">{tv.lobby.waiting}</p>
		{:else}
			<ul class="players" aria-live="polite">
				{#each view.players as p (p.id)}
					<li class="p" class:off={!p.connected}>
						<span class="n">{p.name}</span>
						{#if !p.connected}<span class="o">{tv.lobby.offline}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<style>
	.lobby {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: 3vw;
		block-size: 100%;
	}

	.left {
		display: grid;
		grid-template-rows: auto auto 1fr;
		gap: 2.6vh;
		min-block-size: 0;
	}

	.brand {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-md);
		font-weight: 800;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--color-ice);
		text-shadow: var(--glow-ice);
	}

	.eyebrow {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-md);
		font-weight: 750;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--color-dust);
	}

	.code {
		display: flex;
		gap: 1.4vw;
		margin: 1vh 0 0;
	}

	.ch {
		display: grid;
		place-items: center;
		flex: 1 1 0;
		max-inline-size: 11vw;
		aspect-ratio: 3 / 4;
		border: 1px solid rgb(255 160 180 / 0.32);
		border-radius: 1.2vh;
		background:
			radial-gradient(120% 85% at 50% 0%, rgb(255 140 150 / 0.22), transparent 60%),
			linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet));
		box-shadow:
			inset 0 1px 0 rgb(255 225 205 / 0.35),
			inset 0 -1.2vh 2.4vh rgb(0 0 0 / 0.3),
			var(--glow-tile),
			var(--shadow-lift);
		font-family: var(--font-display);
		font-size: 21vh;
		font-weight: 800;
		line-height: 1;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text);
	}

	.join {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 2.4vw;
		min-block-size: 0;
	}

	.qr {
		--qr-size: 34vh;
		--qr-text-size: 2.2vh;
	}

	.how {
		display: grid;
		gap: 1.2vh;
	}

	.how .eyebrow {
		color: var(--color-tungsten);
		font-size: var(--tv-text-lg);
		letter-spacing: 0.04em;
		line-height: 1;
	}

	.sub {
		margin: 0;
		font-size: var(--tv-text-sm);
		color: var(--color-dust);
	}

	.url {
		margin: 0.6vh 0 0;
		font-size: var(--tv-text-sm);
		font-weight: 700;
		color: var(--color-ice);
		overflow-wrap: anywhere;
		font-variant-numeric: tabular-nums;
	}

	.right {
		display: grid;
		grid-template-rows: auto 1fr;
		gap: 2.4vh;
		padding: 3vh 2.2vw;
		border: 1px solid var(--color-line);
		border-radius: 1.6vh;
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow:
			inset 0 1px 0 rgb(255 233 207 / 0.08),
			var(--shadow-deep);
		min-block-size: 0;
	}

	.right .eyebrow {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		padding-block-end: 1.6vh;
		border-block-end: 2px solid var(--color-ice);
		box-shadow: 0 0.5vh 1.2vh -0.6vh rgb(127 227 240 / 0.6);
	}

	.count {
		font-variant-numeric: tabular-nums;
		color: var(--color-faint);
	}

	.waiting {
		align-self: center;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--tv-text-lg);
		font-weight: 700;
		text-align: center;
		color: var(--color-dust);
	}

	.players {
		display: grid;
		align-content: start;
		gap: 1.4vh;
		margin: 0;
		padding: 0;
		list-style: none;
		min-block-size: 0;
	}

	.p {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1vw;
		padding: 1.1vh 1.6vw;
		border: 1px solid rgb(255 160 180 / 0.32);
		border-radius: 1.1vh;
		background: linear-gradient(180deg, var(--color-velvet-lit), var(--color-velvet));
		box-shadow: var(--shadow-lift);
		font-size: var(--tv-text-md);
		font-weight: 650;
		line-height: 1.15;
	}

	.n {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.off {
		border-style: dashed;
		color: var(--color-faint);
	}

	.o {
		font-size: var(--tv-text-sm);
		font-weight: 600;
		color: var(--color-dust);
		white-space: nowrap;
	}

	@media (prefers-reduced-motion: no-preference) {
		.p {
			animation: pop var(--dur-slow) var(--ease-stage) both;
		}
	}

	@keyframes pop {
		from {
			opacity: 0;
			transform: translateX(3vw) scale(0.96);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
