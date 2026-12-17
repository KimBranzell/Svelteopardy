<script lang="ts">
	import { bank as t } from '../strings.ts';
	import { uid } from '../ui/uid.ts';

	interface Props {
		ok: boolean;
		okText: string;
		title: string;
		items: string[];
	}
	let { ok, okText, title, items }: Props = $props();

	const id = uid('missing');
</script>

<section class="banner" class:ok aria-labelledby="{id}-h">
	{#if ok}
		<h2 id="{id}-h">{okText}</h2>
	{:else}
		<h2 id="{id}-h">{title}</h2>
		<ul>
			{#each items as item (item)}<li>{item}</li>{:else}<li>{t.editor.missingGeneric}</li>{/each}
		</ul>
	{/if}
</section>

<style>
	.banner {
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-wait);
		border-radius: var(--radius-m);
		background: rgb(255 197 102 / 0.08);
	}

	.banner.ok {
		border-color: var(--color-ok);
		background: rgb(94 230 160 / 0.08);
	}

	h2 {
		margin: 0;
		font-size: var(--text-md);
		font-family: var(--font-body);
		font-weight: 700;
	}

	ul {
		margin: var(--space-2) 0 0;
		padding-inline-start: 1.25em;
		color: var(--color-dust);
	}
</style>
