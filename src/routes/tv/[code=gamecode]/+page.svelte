<script lang="ts">
	import { page } from '$app/stores';
	import { normalizeCode } from '$lib/game/code.ts';
	import TvScreen from '$lib/tv/TvScreen.svelte';

	const code = $derived(normalizeCode($page.params.code ?? '') ?? '');
</script>

{#key code}
	<TvScreen {code} />
{/key}
