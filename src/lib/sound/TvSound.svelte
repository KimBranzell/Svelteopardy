<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { TvView } from '$lib/game/view.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import { tv } from '$lib/strings.ts';
	import { createBaseline } from './baseline.ts';
	import { cuesFor } from './cues.ts';
	import { createEngine, type AudioContextLike, type Engine } from './engine.ts';
	import { timelineFor, toAudioTime } from './timeline.ts';

	let { view, locked = $bindable(false) }: { view: TvView; locked?: boolean } = $props();

	const session = getSession();
	const PROMPT_GRACE_MS = 300;
	const LEAD_MS = 200; // fire a timed sound this long before it is due, then schedule it on the audio clock

	let ctx: AudioContext | null = null;
	let engine: Engine | null = null;
	const baseline = createBaseline<TvView>(untrack(() => session.epoch));
	let timelineKey: string | null = null;
	let musicOn = false;
	let lobbyOn = false;
	let timers: ReturnType<typeof setTimeout>[] = [];

	let ctxState = $state<string>('none');
	let skipped = $state(false);
	// A new context reports 'suspended' until its first statechange, even where autoplay is
	// allowed: only prompt once it has stayed unrunning for a short grace.
	let settled = $state(false);
	const stuck = $derived(
		view.sound.on && !skipped && ctxState !== 'none' && ctxState !== 'running'
	);
	$effect(() => {
		if (!stuck) {
			settled = false;
			return;
		}
		const t = setTimeout(() => (settled = true), PROMPT_GRACE_MS);
		return () => clearTimeout(t);
	});
	const prompting = $derived(stuck && settled);
	$effect(() => {
		locked = prompting;
	});

	/** Test hook: with `window.__festquizSoundLog` set to an array, every Engine call is recorded. */
	function logged(e: Engine): Engine {
		const log = (window as unknown as { __festquizSoundLog?: unknown }).__festquizSoundLog;
		if (!Array.isArray(log)) return e;
		return new Proxy(e, {
			get(target, m: string) {
				const fn = target[m as keyof Engine] as (...a: unknown[]) => unknown;
				return (...a: unknown[]) => {
					log.push({ m, a });
					return fn.apply(target, a);
				};
			}
		});
	}

	function ensure(): Engine | null {
		if (engine) return engine;
		try {
			const c = new AudioContext();
			ctx = c;
			ctxState = c.state;
			c.onstatechange = () => {
				const was = ctxState;
				ctxState = c.state;
				if (c.state === 'running' && was !== 'running') {
					// The audio clock stood still while suspended: realign music and lobby loop.
					skipped = false;
					timelineKey = null;
					if (view) untrack(() => process(view));
				}
			};
			try {
				engine = logged(createEngine(c as unknown as AudioContextLike));
			} catch (err) {
				c.close().catch(() => {});
				ctx = null;
				throw err;
			}
		} catch {
			skipped = true; // no Web Audio: no overlay, no sound
		}
		return engine;
	}

	const running = () => ctx?.state === 'running';
	const serverNow = () => Date.now() + session.offset();

	function clearTimers() {
		for (const t of timers) clearTimeout(t);
		timers = [];
	}

	function rebuild(e: Engine, v: TvView) {
		clearTimers();
		const tl = timelineFor(v);
		const now = serverNow();
		const at = (serverT: number, fire: (when: number) => void) => {
			const wait = serverT - now;
			if (wait <= 0) return;
			timers.push(
				setTimeout(
					() => {
						if (!ctx || !running()) return;
						fire(toAudioTime(serverT, serverNow(), ctx.currentTime));
					},
					Math.max(0, wait - LEAD_MS)
				)
			);
		};
		for (const t of tl.ticks) at(t, (when) => e.tick(when));
		if (tl.timeUp !== null) at(tl.timeUp, (when) => e.timeUp(when));

		if (tl.music && running() && now >= tl.music.start && now < tl.music.end) {
			e.startMusic(now - tl.music.start);
			musicOn = true;
		} else if (musicOn && !tl.music) {
			e.stopMusic();
			musicOn = false;
		}
		if (tl.lobby && !lobbyOn && running()) {
			e.startLobby();
			lobbyOn = true;
		} else if (!tl.lobby && lobbyOn) {
			e.stopLobby();
			lobbyOn = false;
		}
	}

	function process(v: TvView) {
		const e = ensure();
		if (!e) return;
		const step = baseline.step(session.epoch, v);
		if (step.fresh) timelineKey = null;
		e.setLevel(v.sound.on, v.sound.volume);
		e.setChoice(v.sound.variants, v.sound.music);
		if (running()) for (const cue of cuesFor(step.prev, v)) e.play(cue);
		const key = `${v.phase}|${v.deadline}`;
		if (key !== timelineKey) {
			timelineKey = key;
			rebuild(e, v);
		}
	}

	$effect(() => {
		const v = view;
		void session.epoch;
		untrack(() => process(v));
	});

	function unlock() {
		const e = ensure();
		if (!e || !ctx) return;
		ctx.resume().catch(() => {});
	}

	onDestroy(() => {
		locked = false;
		clearTimers();
		if (ctx) ctx.onstatechange = null;
		engine?.close();
		engine = null;
		ctx = null;
	});
</script>

{#if prompting}
	<div class="unlock">
		<button type="button" class="go" onclick={unlock}>{tv.sound.unlock}</button>
		<button type="button" class="skip" onclick={() => (skipped = true)}>{tv.sound.skip}</button>
	</div>
{/if}

<style>
	/* Sits in the band TvScreen reserves below the scene, so it never covers content. */
	.unlock {
		position: absolute;
		inset-block-end: 1.2vh;
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 6;
		display: flex;
		align-items: center;
		gap: 1.2vw;
		padding: 0.6vh 0.6vw;
		border: 2px solid rgb(255 233 207 / 0.35);
		border-radius: var(--radius-pill);
		background: rgb(18 7 12 / 0.94);
		box-shadow: var(--shadow-lift);
	}

	button {
		min-block-size: var(--target-min);
		margin: 0;
		border: 2px solid transparent;
		border-radius: var(--radius-pill);
		font: inherit;
		font-size: var(--tv-text-sm);
		font-weight: 700;
		letter-spacing: 0.04em;
		cursor: pointer;
	}

	button:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.go {
		padding: 1.2vh 2.4vw;
		background: var(--color-tungsten);
		color: var(--color-night);
		box-shadow:
			0 0 1.5rem rgb(255 170 120 / 0.4),
			var(--shadow-lift);
	}

	.skip {
		padding: 1.2vh 1.6vw;
		border-color: rgb(255 233 207 / 0.55);
		background: rgb(18 7 12 / 0.92);
		color: var(--color-tungsten);
	}

	@media (forced-colors: active) {
		button {
			border-color: ButtonText;
		}
	}
</style>
