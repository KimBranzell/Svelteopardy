<script lang="ts">
	import { onMount } from 'svelte';
	import { help as t } from '$lib/strings.ts';

	const RELEASES = 'https://github.com/KimBranzell/Svelteopardy/releases/latest';
	let version = $state('');

	onMount(() => {
		fetch('/api/info')
			.then((r) => r.json())
			.then(
				(info: { version?: string }) => (version = info.version ?? ''),
				() => {}
			);
	});
</script>

<svelte:head><title>{t.title} · Festquiz</title></svelte:head>

<main>
	<header class="top">
		<a class="link" href="/">← {t.back}</a>
	</header>

	<h1>{t.title}</h1>
	<p class="lede">
		{t.lede}
		{#if version}<span class="version">{t.version(version)}</span>{/if}
	</p>

	<section aria-labelledby="dl-h">
		<h2 id="dl-h">{t.downloadTitle}</h2>
		<p>
			<a class="link" href={RELEASES} target="_blank" rel="noopener noreferrer"
				>{t.downloadLink}<span class="sr-only"> {t.downloadNewTab}</span></a
			>
		</p>
		<h3>{t.macTitle}</h3>
		<ol>
			{#each t.macSteps as step (step)}<li>{step}</li>{/each}
		</ol>
		<p class="note">{t.macPick}</p>
		<h3>{t.winTitle}</h3>
		<ol>
			{#each t.winSteps as step (step)}<li>{step}</li>{/each}
		</ol>
		<p class="note">{t.winBrowser}</p>
	</section>

	<section aria-labelledby="warn-h">
		<h2 id="warn-h">{t.warnTitle}</h2>
		<p>{t.warnWhy}</p>
		<h3>{t.warnMacTitle}</h3>
		<ol>
			{#each t.warnMacSteps as step (step)}<li>{step}</li>{/each}
		</ol>
		<p class="note">{t.warnMacOld}</p>
		<h3>{t.warnWinTitle}</h3>
		<ol>
			{#each t.warnWinSteps as step (step)}<li>{step}</li>{/each}
		</ol>
	</section>

	<section aria-labelledby="fw-h">
		<h2 id="fw-h">{t.firewallTitle}</h2>
		<p>{t.firewallLede}</p>
		<ul>
			<li>{t.firewallWin}</li>
			<li>{t.firewallMac}</li>
		</ul>
	</section>

	<section aria-labelledby="lost-h">
		<h2 id="lost-h">{t.lostTitle}</h2>
		<p>{t.lostLede}</p>
		<ol>
			{#each t.lostSteps as step (step)}<li>{step}</li>{/each}
		</ol>
	</section>

	<section aria-labelledby="quit-h">
		<h2 id="quit-h">{t.quitTitle}</h2>
		<ul>
			<li>{t.quitMac}</li>
			<li>{t.quitWin}</li>
		</ul>
		<p>{t.quitSaved}</p>
	</section>

	<section aria-labelledby="saved-h">
		<h2 id="saved-h">{t.savedTitle}</h2>
		<p>{t.savedText}</p>
		<p>{t.savedMac}</p>
		<p>{t.savedLog}</p>
	</section>

	<section aria-labelledby="shots-h">
		<h2 id="shots-h">{t.shotsTitle}</h2>
		<figure>
			<img src="/help/start.png" alt={t.shotStart} width="1100" height="600" />
		</figure>
		<figure>
			<img src="/help/tv.png" alt={t.shotTv} width="1100" height="620" />
		</figure>
		<figure class="phone">
			<img src="/help/mobil.png" alt={t.shotPhone} width="390" height="760" />
		</figure>
	</section>
</main>

<style>
	main {
		display: grid;
		align-content: start;
		gap: var(--space-5);
		max-inline-size: 44rem;
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: var(--space-5) var(--space-5) var(--space-8);
	}

	.link {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		color: var(--color-dust);
		font-weight: 650;
		text-underline-offset: 0.2em;
	}

	.link:hover {
		color: var(--color-tungsten);
	}

	h1 {
		margin: 0;
		font-size: clamp(2.5rem, 9vw, 4rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	section {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		box-shadow: var(--shadow-lift);
	}

	h2 {
		margin: 0;
		font-size: var(--text-xl);
	}

	h3 {
		margin: var(--space-2) 0 0;
		font-size: var(--text-lg);
	}

	p,
	ol,
	ul {
		margin: 0;
	}

	ol,
	ul {
		display: grid;
		gap: var(--space-2);
		padding-inline-start: 1.5em;
	}

	.lede,
	.note {
		color: var(--color-dust);
	}

	.version {
		white-space: nowrap;
	}

	figure {
		margin: 0;
	}

	img {
		display: block;
		max-inline-size: 100%;
		block-size: auto;
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
	}

	.phone img {
		max-inline-size: 20rem;
	}
</style>
