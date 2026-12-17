<script lang="ts">
	import type { Snippet } from 'svelte';
	import Dialog from '../host/Dialog.svelte';
	import { bank as t } from '../strings.ts';
	import Button from '../ui/Button.svelte';
	import { uid } from '../ui/uid.ts';
	import './editor.css';

	interface Props {
		title: string;
		query: string;
		count: number;
		children: Snippet;
	}
	let { title, query = $bindable(), count, children }: Props = $props();

	const id = uid('pick');
	let dialog = $state<Dialog>();
	let search = $state<HTMLInputElement>();

	export function show() {
		dialog?.show();
		search?.focus();
	}
	export function close() {
		dialog?.close();
	}
</script>

<Dialog bind:this={dialog} {title}>
	<div class="ed-field">
		<label for="{id}-q">{t.board.pickSearch}</label>
		<input
			id="{id}-q"
			bind:this={search}
			class="ed-input"
			type="search"
			autocomplete="off"
			bind:value={query}
		/>
	</div>
	<p class="pk-count" role="status">{t.page.resultCount(count)}</p>
	{#if count}
		<ul class="pk-list">
			{@render children()}
		</ul>
	{:else}
		<p class="pk-empty">{t.board.pickEmpty}</p>
	{/if}
	<Button variant="secondary" onclick={() => dialog?.close()}>{t.board.pickClose}</Button>
</Dialog>
