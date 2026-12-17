<script lang="ts">
	import { tv } from '$lib/strings.ts';
	import TvCodeForm from '$lib/tv/TvCodeForm.svelte';
</script>

<svelte:head><title>{tv.title()}</title></svelte:head>

<main>
	<TvCodeForm />
</main>

<style>
	main {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: 4vh 4vw;
	}
</style>
