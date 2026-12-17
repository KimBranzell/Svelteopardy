<script lang="ts">
	import { remainingMs } from '../client/clock.ts';
	import { ui } from '../strings.ts';

	interface Props {
		deadline: number | null;
		offset: number;
		totalMs: number;
	}

	let { deadline, offset, totalMs }: Props = $props();

	const R = 45;
	const CIRC = 2 * Math.PI * R;

	let now = $state(Date.now());
	let reducedMotion = $state(false);

	$effect(() => {
		const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
		reducedMotion = mq.matches;
		const onChange = () => (reducedMotion = mq.matches);
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	// Smooth ring via rAF; under reduced motion a 4 Hz tick and a stepped ring.
	$effect(() => {
		if (deadline === null) return;
		now = Date.now();
		if (reducedMotion) {
			const t = setInterval(() => (now = Date.now()), 250);
			return () => clearInterval(t);
		}
		let raf = 0;
		const loop = () => {
			now = Date.now();
			if ((remainingMs(deadline, offset, now) ?? 0) > 0) raf = requestAnimationFrame(loop);
		};
		raf = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(raf);
	});

	const left = $derived(remainingMs(deadline, offset, now));
	const seconds = $derived(left === null ? null : Math.ceil(left / 1000));
	const fraction = $derived.by(() => {
		if (left === null || totalMs <= 0) return 1;
		const ms = reducedMotion ? (seconds ?? 0) * 1000 : left;
		return Math.min(1, Math.max(0, ms / totalMs));
	});
	const urgent = $derived(seconds !== null && seconds <= 3);
	const label = $derived(seconds === null ? ui.countdown.idle : ui.countdown.remaining(seconds));
</script>

<div class="countdown" class:urgent class:idle={seconds === null} role="timer" aria-label={label}>
	<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
		<circle class="track" cx="50" cy="50" r={R} />
		<circle
			class="arc"
			cx="50"
			cy="50"
			r={R}
			stroke-dasharray={CIRC}
			stroke-dashoffset={CIRC * (1 - fraction)}
		/>
	</svg>
	<span class="num" aria-hidden="true">{seconds ?? '–'}</span>
</div>

<style>
	.countdown {
		--size: var(--countdown-size, 6rem);
		position: relative;
		display: inline-grid;
		place-items: center;
		inline-size: var(--size);
		block-size: var(--size);
		color: var(--color-ice);
	}

	svg {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		transform: rotate(-90deg);
		overflow: visible;
	}

	circle {
		fill: none;
		stroke-width: 7;
	}

	.track {
		stroke: rgb(127 227 240 / 0.16);
	}

	.arc {
		stroke: currentColor;
		stroke-linecap: round;
		filter: drop-shadow(0 0 3px rgb(127 227 240 / 0.7));
	}

	.num {
		font-family: var(--font-display);
		font-weight: 800;
		font-size: calc(var(--size) * 0.46);
		line-height: 1;
		font-variant-numeric: tabular-nums lining-nums;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text-soft);
	}

	.urgent {
		color: var(--color-rose);
	}

	.urgent .arc {
		filter: drop-shadow(0 0 4px rgb(255 92 122 / 0.85));
	}

	.urgent .num {
		animation: beat 1s var(--ease-out) infinite;
	}

	.idle {
		color: rgb(127 227 240 / 0.35);
	}

	.idle .arc {
		filter: none;
	}

	.idle .num {
		color: var(--color-faint);
		text-shadow: none;
	}

	@keyframes beat {
		0% {
			transform: scale(1.12);
		}
		40%,
		100% {
			transform: scale(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.urgent .num {
			animation: none;
		}
	}

	@media (forced-colors: active) {
		.arc {
			stroke: CanvasText;
			filter: none;
		}

		.track {
			stroke: GrayText;
		}
	}
</style>
