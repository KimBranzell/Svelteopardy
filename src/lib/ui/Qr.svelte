<script lang="ts">
	import QRCode from 'qrcode';

	interface Props {
		text: string;
		label: string;
	}

	let { text, label }: Props = $props();

	const QUIET = 2;

	const qr = $derived.by(() => {
		const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
		const { size } = modules;
		let d = '';
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				if (modules.get(y, x)) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
			}
		}
		return { d, box: size + QUIET * 2 };
	});
</script>

<figure class="qr">
	<div class="card">
		<svg viewBox="0 0 {qr.box} {qr.box}" role="img" aria-label={label} shape-rendering="crispEdges">
			<rect width={qr.box} height={qr.box} fill="#fff" />
			<path d={qr.d} fill="#12070c" />
		</svg>
	</div>
	<figcaption>{text}</figcaption>
</figure>

<style>
	.qr {
		display: inline-grid;
		justify-items: center;
		gap: var(--space-3);
		margin: 0;
		max-inline-size: 100%;
	}

	.card {
		inline-size: var(--qr-size, 14rem);
		max-inline-size: 100%;
		padding: 4%;
		border-radius: var(--radius-m);
		background: #fff;
		box-shadow:
			0 0 0 1px rgb(255 233 207 / 0.5),
			0 0 2.5rem rgb(255 200 160 / 0.28),
			var(--shadow-deep);
	}

	svg {
		display: block;
		inline-size: 100%;
		block-size: auto;
	}

	figcaption {
		max-inline-size: 100%;
		font-family: var(--font-body);
		font-size: var(--qr-text-size, var(--text-md));
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.01em;
		color: var(--color-tungsten);
		text-align: center;
		overflow-wrap: anywhere;
	}

	@media (forced-colors: active) {
		.card,
		svg rect,
		svg path {
			forced-color-adjust: none;
		}
	}
</style>
