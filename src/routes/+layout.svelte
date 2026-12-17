<script lang="ts">
	import type { Snippet } from 'svelte';
	import '@fontsource-variable/big-shoulders-display';
	import '@fontsource-variable/familjen-grotesk';
	import '$lib/ui/theme.css';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
