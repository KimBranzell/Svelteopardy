<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { FINAL_ANSWER_MAX, FINAL_ANSWER_MS } from '$lib/game/constants.ts';
	import { getSession } from '$lib/client/session.svelte.ts';
	import type { ErrorCode } from '$lib/game/types.ts';
	import { errorText, player } from '$lib/strings.ts';
	import Countdown from '$lib/ui/Countdown.svelte';
	import { uid } from '$lib/ui/uid.ts';
	import { createDraft, type DraftStatus } from './draft.ts';

	interface Props {
		/** Server-clock deadline. */
		deadline: number;
		/** The answer the server holds. */
		current: string;
		question: string | null;
		category: string | null;
	}

	let { deadline, current, question, category }: Props = $props();

	const session = getSession();
	const id = uid('final');
	const f = player.final;

	let value = $state(untrack(() => current));
	let status = $state<DraftStatus>('idle');
	let timeUp = $state(false);
	let errorCode = $state<ErrorCode | null>(null);
	let announced = $state('');
	let headingEl = $state<HTMLHeadingElement>();

	// Drafts go straight out (never through the offline queue): only the latest text
	// matters, so while offline nothing is sent and flush() sends it on reconnect.
	const draft = untrack(() =>
		createDraft({
			initial: current,
			deadline,
			offset: () => session.offset(),
			send: async (text) => {
				if (session.status !== 'online') throw 'timeout';
				await session.call('player:finalAnswer', { text });
			},
			onStatus: (s) => (status = s),
			onError: (e) => (errorCode = typeof e === 'string' ? (e as ErrorCode) : null)
		})
	);

	onMount(() => {
		headingEl?.focus({ preventScroll: true });
		const ms = deadline - (Date.now() + session.offset());
		const t = setTimeout(() => (timeUp = true), Math.max(0, ms));
		return () => {
			clearTimeout(t);
			draft.dispose();
		};
	});

	// A server copy replaces the field only while the player has not typed in it (resume).
	$effect(() => {
		const server = current;
		untrack(() => {
			const a = draft.adopt(server);
			if (a !== null) value = a;
		});
	});

	$effect(() => {
		if (session.status === 'online') untrack(() => draft.flush());
	});

	const over = $derived(timeUp || status === 'closed');

	const note = $derived(
		over
			? f.timeUp
			: status === 'sent'
				? f.sent
				: status === 'saving'
					? f.saving
					: status === 'pending'
						? f.typing
						: status === 'error'
							? errorCode && errorCode !== 'timeout'
								? errorText(errorCode)
								: f.error
							: ''
	);

	// Announce only settled states, and only when the text changes (never '' -> text -> '').
	$effect(() => {
		if (over || status === 'sent' || status === 'error') announced = note;
	});
</script>

<section class="final" aria-labelledby="{id}-h">
	<div class="head">
		<h2 id="{id}-h" tabindex="-1" bind:this={headingEl}>{f.title}</h2>
		<div class="cd" style="--countdown-size: 3.5rem">
			<Countdown {deadline} offset={session.offset()} totalMs={FINAL_ANSWER_MS} />
		</div>
	</div>
	{#if category}<p class="cat">{category}</p>{/if}
	{#if question}<p class="q">{question}</p>{/if}

	<div class="field">
		<label for="{id}-a">{f.answerLabel}</label>
		<textarea
			id="{id}-a"
			rows="3"
			maxlength={FINAL_ANSWER_MAX}
			autocomplete="off"
			autocapitalize="sentences"
			spellcheck="false"
			readonly={over}
			aria-readonly={over ? 'true' : undefined}
			aria-describedby="{id}-hint"
			bind:value
			oninput={() => draft.input(value)}
		></textarea>
		<p class="hint" id="{id}-hint">
			{f.hint(FINAL_ANSWER_MAX)}
			<span class="count">{f.count(value.length, FINAL_ANSWER_MAX)}</span>
		</p>
	</div>

	<p
		class="note"
		aria-hidden="true"
		class:error={status === 'error' && !over}
		class:ok={status === 'sent' || over}
	>
		{note}
	</p>
	<!-- Screen readers hear only the settled states, not every keystroke's "sending". -->
	<p class="sr-only" role="status">{announced}</p>
</section>

<style>
	.final {
		display: grid;
		align-content: start;
		gap: var(--space-3);
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: 800;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		color: var(--color-tungsten);
		text-shadow: var(--glow-text);
	}

	h2:focus-visible {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	.cat {
		margin: 0;
		font-weight: 650;
		color: var(--color-ice);
	}

	.q {
		margin: 0;
		padding: var(--space-3);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
		font-size: var(--text-lg);
		font-weight: 650;
		overflow-wrap: anywhere;
	}

	.field {
		display: grid;
		gap: var(--space-1);
	}

	label {
		font-weight: 650;
		color: var(--color-tungsten);
	}

	textarea {
		inline-size: 100%;
		min-block-size: 6.5rem;
		padding: 0.6em 0.8em;
		border: 2px solid rgb(255 233 207 / 0.55);
		border-radius: var(--radius-m);
		background: var(--color-curtain);
		color: var(--color-tungsten);
		font: inherit;
		font-size: var(--text-lg);
		resize: vertical;
	}

	textarea:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}

	textarea[readonly] {
		border-style: dashed;
		color: var(--color-dust);
	}

	.hint {
		margin: 0;
		color: var(--color-dust);
		font-size: var(--text-sm);
	}

	.count {
		display: block;
		font-variant-numeric: tabular-nums;
	}

	.note {
		min-block-size: 1.5em;
		margin: 0;
		font-weight: 650;
		color: var(--color-wait);
	}

	.note.ok {
		color: var(--color-ok);
	}

	.note.ok:not(:empty)::before {
		content: '✓ ';
	}

	.note.error {
		color: var(--color-bad);
	}

	.note.error::before {
		content: '⚠ ';
	}
</style>
