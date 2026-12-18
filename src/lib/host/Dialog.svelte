<script lang="ts">
	import type { Snippet } from 'svelte';
	import { uid } from '../ui/uid.ts';

	interface Props {
		title: string;
		onclose?: () => void;
		children: Snippet;
	}
	let { title, onclose, children }: Props = $props();

	const id = uid('dlg');
	let el: HTMLDialogElement;

	// Backdrop click closes (mouse-only extra; Esc and the buttons cover the keyboard).
	$effect(() => {
		const onclick = (e: MouseEvent) => {
			if (e.target === el) el.close();
		};
		el.addEventListener('click', onclick);
		return () => el.removeEventListener('click', onclick);
	});

	// A child marked data-autofocus takes the first focus instead of the first control.
	export function show() {
		if (el.open) return;
		el.showModal();
		el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
	}
	export function close() {
		if (el.open) el.close();
	}
</script>

<!-- Native modal: focus is trapped and restored, Esc closes. -->
<dialog bind:this={el} aria-labelledby="{id}-t" {onclose}>
	<div class="body">
		<h2 id="{id}-t">{title}</h2>
		{@render children()}
	</div>
</dialog>

<style>
	dialog {
		inline-size: min(34rem, calc(100vw - 2rem));
		max-block-size: calc(100dvh - 2rem);
		padding: 0;
		border: 1px solid rgb(255 160 180 / 0.35);
		border-radius: var(--radius-l);
		background: linear-gradient(180deg, var(--color-curtain-raised), var(--color-curtain));
		color: var(--color-tungsten);
		box-shadow: var(--shadow-deep);
	}

	dialog::backdrop {
		background: rgb(10 3 6 / 0.78);
	}

	.body {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-5);
	}

	h2 {
		margin: 0;
		font-size: var(--text-xl);
	}
</style>
