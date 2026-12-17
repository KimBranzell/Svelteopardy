<script lang="ts">
	import { bank } from '../strings.ts';

	let { value, max, id }: { value: string; max: number; id?: string } = $props();

	const left = $derived(max - value.length);
	const near = $derived(value.length >= max * 0.9);

	// The polite announcement trails typing so it is not read on every keystroke.
	let announced = $state('');
	$effect(() => {
		const text = near ? bank.editor.nearLimit(left) : '';
		const t = setTimeout(() => (announced = text), 600);
		return () => clearTimeout(t);
	});
</script>

<span class="count" class:near {id}>{bank.editor.count(value.length, max)}</span>
<span class="sr-only" role="status">{announced}</span>

<style>
	.count {
		color: var(--color-dust);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	.near {
		color: var(--color-wait);
		font-weight: 700;
	}
</style>
