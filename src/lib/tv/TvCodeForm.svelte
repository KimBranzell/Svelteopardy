<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { normalizeCode } from '$lib/game/code.ts';
	import { errorText, tv } from '$lib/strings.ts';
	import Button from '$lib/ui/Button.svelte';
	import { uid } from '$lib/ui/uid.ts';

	interface Props {
		/** Server-side problem with the code that was just tried (e.g. unknown game). */
		message?: string | null;
	}

	let { message = null }: Props = $props();

	const id = uid('tvcode');
	let value = $state('');
	let error = $state<string | null>(null);
	let input = $state<HTMLInputElement>();

	onMount(() => input?.focus());

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const code = normalizeCode(value);
		if (!code) {
			error = errorText('invalidCode');
			input?.focus();
			return;
		}
		error = null;
		goto(`/tv/${code}`);
	}

	const shown = $derived(error ?? message);
</script>

<form class="form" onsubmit={submit} novalidate>
	<h1>{tv.form.title}</h1>
	<div class="field">
		<label for={id}>{tv.form.label}</label>
		<input
			{id}
			bind:this={input}
			bind:value
			type="text"
			inputmode="text"
			autocomplete="off"
			autocapitalize="characters"
			autocorrect="off"
			spellcheck="false"
			maxlength="8"
			aria-describedby="{id}-hint {id}-err"
			aria-invalid={shown ? 'true' : undefined}
		/>
		<p class="hint" id="{id}-hint">{tv.form.hint}</p>
		<p class="error" id="{id}-err" role="alert">{shown ?? ''}</p>
	</div>
	<Button type="submit" size="lg">{tv.form.submit}</Button>
</form>

<style>
	.form {
		display: grid;
		justify-items: center;
		gap: 3vh;
		inline-size: min(60rem, 90vw);
		text-align: center;
	}

	h1 {
		margin: 0;
		font-size: var(--tv-text-xl);
		text-transform: uppercase;
		text-shadow: var(--glow-text);
	}

	.field {
		display: grid;
		justify-items: center;
		gap: 1.2vh;
		inline-size: 100%;
	}

	label {
		font-size: var(--tv-text-sm);
		font-weight: 600;
		color: var(--color-dust);
	}

	input {
		inline-size: min(100%, 14ch);
		padding: 1vh 2vw;
		border: 2px solid rgb(255 160 180 / 0.45);
		border-radius: var(--radius-m);
		background: var(--color-unlit);
		box-shadow: var(--shadow-inset);
		color: var(--color-tungsten);
		font-family: var(--font-display);
		font-size: var(--tv-text-xl);
		font-weight: 800;
		letter-spacing: 0.3em;
		text-align: center;
		text-transform: uppercase;
		text-shadow: var(--glow-text);
		caret-color: var(--color-ice);
	}

	input[aria-invalid='true'] {
		border-color: var(--color-bad);
	}

	.hint {
		margin: 0;
		font-size: var(--tv-text-sm);
		color: var(--color-dust);
	}

	.error {
		min-block-size: 1.5em;
		margin: 0;
		font-size: var(--tv-text-md);
		font-weight: 600;
		color: var(--color-bad);
	}
</style>
