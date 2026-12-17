import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraft } from './draft.ts';

const T0 = 1_000_000;

function setup(over: Partial<Parameters<typeof createDraft>[0]> = {}) {
	const sent: string[] = [];
	const states: string[] = [];
	const draft = createDraft({
		initial: '',
		deadline: T0 + 30_000,
		offset: () => 0,
		send: async (t) => void sent.push(t),
		onStatus: (s) => states.push(s),
		...over
	});
	return { draft, sent, states };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

describe('draft sending', () => {
	it('debounces typing to one send of the latest text', async () => {
		const { draft, sent } = setup();
		draft.input('a');
		await vi.advanceTimersByTimeAsync(300);
		draft.input('ab');
		await vi.advanceTimersByTimeAsync(300);
		expect(sent).toEqual([]);
		draft.input('abc');
		await vi.advanceTimersByTimeAsync(500);
		expect(sent).toEqual(['abc']);
	});

	it('sends once more about 1 s before the deadline, corrected by the clock offset', async () => {
		// Server clock is 5 s ahead of the client: the deadline is 25 s away locally.
		const { draft, sent } = setup({ offset: () => 5000 });
		draft.input('x');
		await vi.advanceTimersByTimeAsync(600);
		expect(sent).toEqual(['x']);
		await vi.advanceTimersByTimeAsync(23_000);
		expect(sent).toEqual(['x']);
		await vi.advanceTimersByTimeAsync(1100);
		expect(sent).toEqual(['x', 'x']);
	});

	it('lead send carries what is in the field even if typing was never debounced out', async () => {
		const { draft, sent } = setup();
		await vi.advanceTimersByTimeAsync(28_800);
		draft.input('sent late'); // its debounce would fire at 29.3 s, after the 29 s lead send
		await vi.advanceTimersByTimeAsync(300);
		expect(sent).toEqual(['sent late']);
	});

	it('sends an edit made after the lead point (deadline - 300 ms) before the deadline', async () => {
		const { draft, sent } = setup();
		await vi.advanceTimersByTimeAsync(29_700);
		sent.length = 0;
		draft.input('last second');
		await vi.advanceTimersByTimeAsync(299);
		expect(sent).toEqual(['last second']);
	});

	it('reports the error code from a failed send', async () => {
		const codes: unknown[] = [];
		const { draft } = setup({
			send: async () => {
				throw 'tooLate';
			},
			onError: (c) => codes.push(c)
		});
		draft.input('a');
		await vi.advanceTimersByTimeAsync(500);
		expect(codes).toEqual(['tooLate']);
	});

	it('treats tooLate/wrongPhase at or after the deadline as closed, not as an error', async () => {
		const codes: unknown[] = [];
		const { draft, states } = setup({
			send: async (t) => {
				if (t !== 'last') return;
				await new Promise((r) => setTimeout(r, 200));
				throw 'tooLate';
			},
			onError: (c) => codes.push(c)
		});
		await vi.advanceTimersByTimeAsync(29_850);
		draft.input('last');
		await vi.advanceTimersByTimeAsync(400); // send leaves before the deadline, ack lands after
		expect(states.at(-1)).toBe('closed');
		expect(codes).toEqual([]);
	});

	it('still reports tooLate as an error when it arrives before the deadline', async () => {
		const { draft, states } = setup({
			send: async () => {
				throw 'wrongPhase';
			}
		});
		draft.input('a');
		await vi.advanceTimersByTimeAsync(500);
		expect(states.at(-1)).toBe('error');
	});

	it('never sends after the deadline', async () => {
		const { draft, sent } = setup();
		await vi.advanceTimersByTimeAsync(31_000);
		const n = sent.length;
		draft.input('too late');
		await vi.advanceTimersByTimeAsync(2000);
		expect(sent.length).toBe(n);
	});

	it('reports saving, sent and error', async () => {
		let fail = true;
		const { draft, states } = setup({
			send: async () => {
				if (fail) throw 'wrongPhase';
			}
		});
		draft.input('a');
		await vi.advanceTimersByTimeAsync(500);
		expect(states).toContain('saving');
		expect(states.at(-1)).toBe('error');
		fail = false;
		draft.input('ab');
		await vi.advanceTimersByTimeAsync(500);
		expect(states.at(-1)).toBe('sent');
	});

	it('flush() sends unsent text immediately (reconnect) and skips when clean', async () => {
		const { draft, sent } = setup();
		draft.input('a');
		draft.flush();
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toEqual(['a']);
		draft.flush();
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toEqual(['a']);
	});

	it('dispose stops all timers', async () => {
		const { draft, sent } = setup();
		draft.input('a');
		draft.dispose();
		await vi.advanceTimersByTimeAsync(40_000);
		expect(sent).toEqual([]);
	});
});

describe('draft adopt', () => {
	it('adopts the server copy while untouched', () => {
		const { draft } = setup();
		expect(draft.adopt('from server')).toBe('from server');
	});

	it('does not overwrite once the player has typed, even with an older server copy', async () => {
		const { draft } = setup({ initial: 'old' });
		draft.input('old plus more');
		expect(draft.adopt('old')).toBeNull();
		await vi.advanceTimersByTimeAsync(500);
		expect(draft.adopt('older')).toBeNull();
	});

	it('shows an initial server copy as sent', () => {
		const { states } = setup({ initial: 'saved' });
		expect(states).toEqual(['sent']);
	});
});
