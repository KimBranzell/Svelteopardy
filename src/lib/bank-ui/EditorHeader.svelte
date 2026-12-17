<script lang="ts">
	import type { SaveState } from '../client/bank.svelte.ts';
	import { bank as t } from '../strings.ts';
	import SaveStatus from './SaveStatus.svelte';

	interface Props {
		backHref: string;
		title: string;
		save?: SaveState;
	}
	let { backHref, title, save }: Props = $props();
</script>

<header class="top">
	<a class="link" href={backHref}>← {t.editor.back}</a>
</header>
{#if save}
	<div class="title-row">
		<h1>{title}</h1>
		<SaveStatus state={save} />
	</div>
{/if}

<style>
	.top {
		display: flex;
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

	.title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h1 {
		margin: 0;
		font-size: clamp(2.5rem, 9vw, 4rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}
</style>
