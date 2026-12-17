<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	interface Props extends HTMLButtonAttributes {
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
		size?: 'md' | 'lg';
		children: Snippet;
	}

	// svelte-ignore custom_element_props_identifier
	let {
		variant = 'primary',
		size = 'md',
		type = 'button',
		class: className = '',
		children,
		...rest
	}: Props = $props();
</script>

<button {type} class="btn {variant} {size} {className}" {...rest}>
	{@render children()}
</button>

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.5em;
		min-block-size: var(--target-min);
		min-inline-size: var(--target-min);
		margin: 0;
		padding: 0.55em 1.15em;
		border: 2px solid transparent;
		border-radius: var(--radius-m);
		font: inherit;
		font-size: var(--text-md);
		font-weight: 650;
		line-height: 1.15;
		text-align: center;
		cursor: pointer;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			border-color var(--dur-fast) var(--ease-out),
			box-shadow var(--dur-fast) var(--ease-out),
			transform var(--dur-fast) var(--ease-out);
	}

	.lg {
		min-block-size: 3.5rem;
		padding: 0.6em 1.5em;
		font-size: var(--text-lg);
	}

	.primary {
		background: var(--color-tungsten);
		color: var(--color-night);
		box-shadow:
			0 0 1.5rem rgb(255 170 120 / 0.3),
			var(--shadow-lift);
	}

	.secondary {
		border-color: rgb(255 233 207 / 0.55);
		background: var(--color-curtain-raised);
		color: var(--color-tungsten);
	}

	.ghost {
		background: transparent;
		color: var(--color-tungsten);
		text-decoration: underline;
		text-decoration-color: rgb(255 233 207 / 0.4);
		text-underline-offset: 0.2em;
	}

	.danger {
		border-color: var(--color-bad);
		background: transparent;
		color: var(--color-bad);
	}

	@media (hover: hover) {
		.primary:hover:not(:disabled, [aria-disabled='true']) {
			background: #fff6ea;
			box-shadow:
				0 0 2rem rgb(255 170 120 / 0.5),
				var(--shadow-lift);
		}

		.secondary:hover:not(:disabled, [aria-disabled='true']),
		.ghost:hover:not(:disabled, [aria-disabled='true']) {
			border-color: var(--color-tungsten);
			background: rgb(255 233 207 / 0.08);
		}

		.danger:hover:not(:disabled, [aria-disabled='true']) {
			background: rgb(255 138 138 / 0.12);
		}
	}

	.btn:active:not(:disabled, [aria-disabled='true']) {
		transform: scale(0.97);
	}

	.btn:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.btn:disabled,
	.btn[aria-disabled='true'] {
		border-color: var(--color-unlit-edge);
		border-style: dashed;
		background: var(--color-unlit);
		color: var(--color-faint);
		text-decoration: none;
		box-shadow: none;
		cursor: not-allowed;
	}

	@media (forced-colors: active) {
		.btn {
			border-color: ButtonText;
		}
	}
</style>
