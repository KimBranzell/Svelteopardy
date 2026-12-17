<script lang="ts">
	import type { SaveState } from '../client/bank.svelte.ts';
	import { bank } from '../strings.ts';

	let { state }: { state: SaveState } = $props();
	const text = $derived(state === 'idle' ? '' : bank.save[state]);
</script>

<!-- The region exists from the start so screen readers pick up later changes. -->
<span class="save {state}" role="status">{text}</span>

<style>
	.save {
		min-block-size: 1.5em;
		color: var(--color-dust);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.saved {
		color: var(--color-ok);
	}

	.saving {
		color: var(--color-wait);
	}

	.error {
		color: var(--color-bad);
	}
</style>
