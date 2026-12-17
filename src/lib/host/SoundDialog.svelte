<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import type { ErrorCode, SoundId } from '../game/types.ts';
	import type { HostView } from '../game/view.ts';
	import { SOUND_IDS, SOUND_VARIANTS, VOLUME_MAX } from '../game/constants.ts';
	import { createEngine, type AudioContextLike, type Engine } from '../sound/engine.ts';
	import { host, errorText } from '../strings.ts';
	import { uid } from '../ui/uid.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from './Dialog.svelte';
	import { createSoundQueue, type SoundPatch } from './soundQueue.ts';

	interface Props {
		view: HostView;
		local: boolean;
		call: (event: string, payload?: unknown) => Promise<object>;
	}
	let { view, local, call }: Props = $props();

	const s = host.sound;
	const id = uid('snd');
	let dialog = $state<Dialog>();
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let working = $state(false);
	let ctx: AudioContext | null = null;
	let engine: Engine | null = null;

	type Group = { key: SoundId | 'music'; label: string };
	const groups: Group[] = [
		...SOUND_IDS.map((key) => ({ key, label: s.labels[key] })),
		{ key: 'music' as const, label: s.musicLabel }
	];
	const variantOf = (key: SoundId | 'music'): number =>
		key === 'music' ? view.sound.music : view.sound.variants[key];

	export function show() {
		error = null;
		notice = null;
		dialog?.show();
	}

	function closeEngine() {
		engine?.close();
		engine = null;
		ctx = null;
	}
	onDestroy(closeEngine);

	let root = $state<HTMLElement>();

	/** Put every control back on the server's value (after a failed or superseded change). */
	function resync() {
		if (!root) return;
		const r = root.querySelector<HTMLInputElement>('input[type=range]');
		if (r && !dragging) r.value = String(view.sound.volume);
		for (const el of root.querySelectorAll<HTMLInputElement>('input[type=radio]'))
			el.checked = variantOf(el.dataset.g as SoundId | 'music') === Number(el.dataset.i);
	}

	// A held range thumb is never moved under the pointer; resync when it is let go.
	let dragging = false;
	$effect(() => {
		const down = (e: PointerEvent) => {
			if ((e.target as HTMLElement | null)?.matches?.('input[type=range]')) dragging = true;
		};
		const up = () => {
			if (!dragging) return;
			dragging = false;
			setTimeout(() => {
				if (!queue.busy) resync();
			}, 0);
		};
		window.addEventListener('pointerdown', down, true);
		window.addEventListener('pointerup', up, true);
		window.addEventListener('pointercancel', up, true);
		return () => {
			window.removeEventListener('pointerdown', down, true);
			window.removeEventListener('pointerup', up, true);
			window.removeEventListener('pointercancel', up, true);
		};
	});

	async function deliver(action: SoundPatch) {
		try {
			await call('host:action', action);
		} catch (e) {
			error = errorText(e as ErrorCode);
		}
	}

	const queue = createSoundQueue(deliver, () => {
		void tick().then(resync);
	});
	const send = (action: SoundPatch) => {
		error = null;
		notice = null;
		queue.push(action);
	};

	// A view from elsewhere (another host device, a reload) also updates the controls.
	const soundKey = $derived(JSON.stringify(view.sound));
	$effect(() => {
		void soundKey;
		if (!queue.busy) void tick().then(resync);
	});

	/** The value the user last asked for (queued or in flight), else the server's. */
	function wanted(key: SoundId | 'music'): number {
		const l = queue.latest;
		if (key === 'music') return l?.music ?? view.sound.music;
		return l?.variants?.[key] ?? view.sound.variants[key];
	}
	const wantedOn = () => queue.latest?.on ?? view.sound.on;

	function choose(key: SoundId | 'music', variant: number) {
		if (wanted(key) === variant) return;
		send(
			key === 'music'
				? { type: 'setSound', music: variant }
				: { type: 'setSound', variants: { [key]: variant } }
		);
	}

	async function save() {
		if (working) return;
		working = true;
		error = null;
		notice = null;
		try {
			await call('host:saveSoundDefault');
			notice = s.saved;
		} catch (e) {
			error = (e as ErrorCode) === 'saveFailed' ? s.saveFailed : errorText(e as ErrorCode);
		} finally {
			working = false;
		}
	}

	/** Preview on this device only. The first press creates the context (a user gesture). */
	function preview(key: SoundId | 'music', variant: number) {
		if (!engine) {
			try {
				ctx = new AudioContext();
				engine = createEngine(ctx as unknown as AudioContextLike);
			} catch {
				return;
			}
		}
		void ctx?.resume?.();
		engine.setLevel(true, view.sound.volume);
		engine.preview(key, variant);
	}
</script>

<Dialog bind:this={dialog} title={s.title} onclose={closeEngine}>
	<div class="inner" bind:this={root}>
		<div class="row">
			<span id="{id}-tg">{s.toggle}</span>
			<button
				type="button"
				class="toggle"
				aria-pressed={view.sound.on}
				aria-labelledby="{id}-tg {id}-st"
				onclick={() => send({ type: 'setSound', on: !wantedOn() })}
			>
				<span id="{id}-st">{view.sound.on ? s.onText : s.offText}</span>
			</button>
		</div>

		<div class="row">
			<label for="{id}-vol">{s.volume}</label>
			<input
				id="{id}-vol"
				type="range"
				min="0"
				max={VOLUME_MAX}
				step="1"
				value={view.sound.volume}
				onchange={(e) => send({ type: 'setSound', volume: Number(e.currentTarget.value) })}
			/>
			<output for="{id}-vol">{view.sound.volume}</output>
		</div>

		<h3>{s.choice}</h3>
		<div class="groups">
			{#each groups as g (g.key)}
				<fieldset>
					<legend>{g.label}</legend>
					{#each Array.from({ length: SOUND_VARIANTS }, (_, i) => i) as i (i)}
						{@const name = s.variants[g.key][i]}
						<div class="opt">
							<label>
								<input
									type="radio"
									name="{id}-{g.key}"
									checked={variantOf(g.key) === i}
									data-g={g.key}
									data-i={i}
									onchange={() => choose(g.key, i)}
								/>
								{name}
							</label>
							<button
								type="button"
								class="play"
								aria-label={s.preview(g.label, name)}
								onclick={() => preview(g.key, i)}>▶</button
							>
						</div>
					{/each}
				</fieldset>
			{/each}
		</div>

		<div class="actions">
			{#if local}
				<Button variant="secondary" aria-disabled={working} onclick={save}>{s.save}</Button>
			{/if}
			<Button variant="ghost" onclick={() => dialog?.close()}>{s.close}</Button>
		</div>
		<p class="msg" class:ok={!error && notice} role="status">{error ?? notice ?? ''}</p>
	</div>
</Dialog>

<style>
	.inner {
		display: grid;
		gap: var(--space-4);
	}

	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.row input[type='range'] {
		flex: 1;
		min-block-size: var(--target-min);
	}

	output {
		min-inline-size: 2ch;
		font-weight: 700;
		text-align: end;
	}

	h3 {
		margin: 0;
		font-size: var(--text-lg);
	}

	.groups {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
		gap: var(--space-3);
		overflow-y: auto;
		max-block-size: max(14rem, 52dvh);
		padding: var(--space-1);
		/* scroll shadows: show there is more above/below */
		background:
			linear-gradient(var(--color-curtain) 30%, transparent) top / 100% 1.5rem local no-repeat,
			linear-gradient(transparent, var(--color-curtain) 70%) bottom / 100% 1.5rem local no-repeat,
			radial-gradient(farthest-side at 50% 0, rgb(0 0 0 / 0.5), transparent) top / 100% 0.6rem
				scroll no-repeat,
			radial-gradient(farthest-side at 50% 100%, rgb(0 0 0 / 0.5), transparent) bottom / 100% 0.6rem
				scroll no-repeat;
	}

	fieldset {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
	}

	legend {
		padding-inline: var(--space-1);
		font-weight: 700;
	}

	.opt {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.opt label {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--space-2);
		min-block-size: var(--target-min);
	}

	.toggle,
	.play {
		min-block-size: var(--target-min);
		min-inline-size: var(--target-min);
		padding: 0 var(--space-3);
		border: 2px solid var(--color-line);
		border-radius: var(--radius-m);
		background: transparent;
		color: inherit;
		font: inherit;
		font-weight: 650;
		cursor: pointer;
	}

	.toggle[aria-pressed='true'] {
		border-color: var(--color-ok);
	}

	:is(.toggle, .play, input):focus-visible {
		outline: 3px solid var(--color-ice);
		outline-offset: 2px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}

	.msg {
		min-block-size: 1.5em;
		margin: 0;
		color: var(--color-bad);
		font-weight: 600;
	}

	.msg.ok {
		color: var(--color-ok);
	}
</style>
