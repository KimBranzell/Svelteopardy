<script lang="ts">
	import Button from '../ui/Button.svelte';
	import { host } from '../strings.ts';
	import Dialog from './Dialog.svelte';

	interface Props {
		title: string;
		text: string;
		confirmLabel: string;
		onconfirm: () => void;
	}
	let { title, text, confirmLabel, onconfirm }: Props = $props();

	let dialog = $state<Dialog>();
	export function show() {
		dialog?.show();
	}
</script>

<Dialog bind:this={dialog} {title}>
	<p>{text}</p>
	<div class="row">
		<Button
			variant="danger"
			onclick={() => {
				dialog?.close();
				onconfirm();
			}}>{confirmLabel}</Button
		>
		<Button variant="secondary" onclick={() => dialog?.close()}>{host.menu.cancel}</Button>
	</div>
</Dialog>

<style>
	p {
		margin: 0;
		color: var(--color-dust);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
</style>
