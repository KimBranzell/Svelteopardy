import type { Bank, BoardIssue } from './types.ts';
import { bank as t } from '../strings.ts';

/** Plain-Swedish description of one board issue. */
export function issueText(bank: Bank | null, i: BoardIssue): string {
	const catName = (id: string) => bank?.categories.find((c) => c.id === id)?.name ?? '';
	switch (i.kind) {
		case 'name':
			return t.issue.name;
		case 'emptySlot':
			return t.issue.emptySlot(i.round, i.slot);
		case 'missing':
			return t.issue.missing(i.round, i.slot);
		case 'incomplete':
			return t.issue.incomplete(i.round, i.slot, catName(i.categoryId));
		case 'duplicate':
			return t.issue.duplicate(catName(i.categoryId));
		case 'finalMissing':
			return t.issue.finalMissing;
		case 'finalIncomplete':
			return t.issue.finalIncomplete;
	}
}
