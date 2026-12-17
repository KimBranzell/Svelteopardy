<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { host } from '$lib/strings.ts';

	let failed = $state(false);

	onMount(async () => {
		const session = getSession();
		session.useRole('host');
		try {
			const res = await session.call<{ code: string; secret: string }>('host:claim', {
				token: $page.params.token
			});
			session.remember({ code: res.code, role: 'host', secret: res.secret });
			await goto('/host', { replaceState: true });
		} catch (e) {
			void (e as ErrorCode);
			failed = true;
		}
	});
</script>

<svelte:head><title>{host.claim.pageTitle}</title></svelte:head>

<main>
	<h1>{host.claim.title}</h1>
	{#if failed}
		<p role="alert">{host.claim.failed}</p>
		<a href="/">{host.toStart}</a>
	{:else}
		<p role="status">{host.connecting}</p>
	{/if}
</main>

<style>
	main {
		display: grid;
		gap: var(--space-4);
		justify-items: center;
		align-content: center;
		min-block-size: 100dvh;
		padding: var(--space-5);
		text-align: center;
	}

	a {
		color: var(--color-ice);
	}
</style>
