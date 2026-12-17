<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Access } from '../client/bank.svelte.ts';
	import { bank } from '../strings.ts';
	import ConnectionBadge from '../ui/ConnectionBadge.svelte';

	interface Props {
		access: Access;
		status: 'connecting' | 'online' | 'offline';
		children: Snippet;
	}
	let { access, status, children }: Props = $props();
</script>

{#if access === 'granted'}
	{@render children()}
{:else if access === 'denied'}
	<section class="gate">
		<h1>{bank.gate.denied}</h1>
		<a href="/">{bank.gate.toStart}</a>
	</section>
{:else if access === 'error'}
	<section class="gate" role="status">
		<p>{bank.gate.error}</p>
		<ConnectionBadge {status} />
	</section>
{:else}
	<!-- Quiet placeholder: reserves space so the page does not jump when the bank arrives. -->
	<div class="loading" role="status" aria-busy="true">
		<span class="sr-only">{bank.gate.loading}</span>
	</div>
{/if}

<style>
	.gate {
		display: grid;
		justify-items: start;
		gap: var(--space-4);
		padding-block: var(--space-7);
	}

	.gate h1,
	.gate p {
		margin: 0;
	}

	.gate h1 {
		font-size: var(--text-2xl);
	}

	.gate p {
		font-size: var(--text-lg);
		color: var(--color-dust);
	}

	a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--target-min);
		color: var(--color-tungsten);
		font-weight: 650;
		text-underline-offset: 0.2em;
	}

	.loading {
		min-block-size: 60dvh;
	}
</style>
