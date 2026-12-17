<script lang="ts">
	import { isPlayableFinal, searchFinals } from '../bank/ops.ts';
	import { lastPlayedText } from '../bank/relative.ts';
	import type { BankFinal } from '../bank/types.ts';
	import { bank as t } from '../strings.ts';
	import PickerDialog from './PickerDialog.svelte';

	interface Props {
		finals: BankFinal[];
		onpick: (id: string) => void;
	}
	let { finals, onpick }: Props = $props();

	let dialog = $state<PickerDialog>();
	let query = $state('');
	let now = $state(0);

	const hits = $derived(searchFinals(finals, query));

	export function show() {
		query = '';
		now = Date.now();
		dialog?.show();
	}

	function pick(fid: string) {
		dialog?.close();
		onpick(fid);
	}
</script>

<PickerDialog bind:this={dialog} title={t.board.pickFinalTitle} bind:query count={hits.length}>
	{#each hits as f (f.id)}
		<li>
			<button type="button" class="pk-item" onclick={() => pick(f.id)}>
				<span class="pk-name">{f.category.trim() || t.page.unnamedFinal}</span>
				<span class="pk-meta">{f.question.trim() || t.page.noQuestion}</span>
				<span class="pk-meta">
					{isPlayableFinal(f) ? t.page.ready : t.board.pickFinalNotReady}
					· {t.page.lastPlayed(lastPlayedText(f.lastPlayedAt, now))}
				</span>
			</button>
		</li>
	{/each}
</PickerDialog>
