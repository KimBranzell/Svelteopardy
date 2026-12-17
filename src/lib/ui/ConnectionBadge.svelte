<script lang="ts">
	import { ui } from '../strings.ts';

	interface Props {
		status: 'connecting' | 'online' | 'offline';
	}

	let { status }: Props = $props();
</script>

<span class="badge {status}" role="status">
	<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
		{#if status === 'online'}
			<circle cx="8" cy="8" r="5" class="fill" />
		{:else if status === 'connecting'}
			<circle cx="8" cy="8" r="5" class="ring" />
			<path d="M8 3a5 5 0 0 1 5 5" class="spin" />
		{:else}
			<circle cx="8" cy="8" r="5" class="ring" />
			<path d="M3.5 12.5l9-9" class="ring" />
		{/if}
	</svg>
	{ui.connection[status]}
</span>

<style>
	.badge {
		display: inline-flex;
		align-items: center;
		gap: 0.45em;
		min-block-size: 2rem;
		padding: 0.25em 0.8em 0.25em 0.6em;
		border: 1px solid currentColor;
		border-radius: var(--radius-pill);
		background: rgb(18 7 12 / 0.75);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.2;
		white-space: nowrap;
	}

	svg {
		inline-size: 1em;
		block-size: 1em;
		flex: none;
		overflow: visible;
	}

	.fill {
		fill: currentColor;
		filter: drop-shadow(0 0 3px currentColor);
	}

	.ring,
	.spin {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.connecting .ring {
		opacity: 0.35;
	}

	.spin {
		transform-origin: 8px 8px;
		animation: spin 0.9s linear infinite;
	}

	.online {
		color: var(--color-ok);
	}

	.connecting {
		color: var(--color-wait);
	}

	.offline {
		color: var(--color-bad);
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
