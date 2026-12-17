<script lang="ts">
	import { bank as t } from '../strings.ts';

	let { href }: { href: string } = $props();
</script>

<section class="missing">
	<h1>{t.editor.notFound}</h1>
	<p>{t.editor.notFoundText}</p>
	<a class="btn-link" {href}>{t.editor.back}</a>
</section>

<style>
	.missing {
		display: grid;
		justify-items: start;
		gap: var(--space-4);
		padding-block: var(--space-6);
	}

	h1 {
		margin: 0;
		font-size: clamp(2.5rem, 9vw, 4rem);
		line-height: 0.9;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	p {
		margin: 0;
		color: var(--color-dust);
	}

	.btn-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: var(--target-min);
		padding: 0.55em 1.15em;
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-curtain-raised);
		color: var(--color-tungsten);
		font-weight: 650;
		text-decoration: none;
	}
</style>
