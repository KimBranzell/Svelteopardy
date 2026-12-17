import { describe, expect, test } from 'vitest';
import { DEFAULT_SOUND } from '../game/constants.ts';
import type { HostView } from '../game/view.ts';
import { createKeymap, isTypingTarget, PENDING_MS } from './keymap.ts';

function view(phase: HostView['phase'], over: Partial<HostView> = {}): HostView {
	return {
		role: 'host',
		code: 'ABCD',
		version: 1,
		serverNow: 0,
		phase,
		board: {
			categories: ['A', 'B', 'C', 'D', 'E', 'F'],
			values: [100, 200, 300, 400, 500],
			played: Array.from({ length: 6 }, () => Array(5).fill(false)),
			clues: []
		},
		players: [],
		clue: null,
		answeringPlayerId: null,
		correctPlayerId: null,
		deadline: null,
		timedOut: false,
		timing: { buzzMs: 10000, answerMs: 15000 },
		sound: DEFAULT_SOUND,
		cause: null,
		lockedOut: [],
		canUndo: true,
		settings: { buzzMs: 10000, answerMs: 15000, earlyPenaltyMs: 500, maxPlayers: 6 },
		round: 0,
		roundCount: 1,
		controlId: null,
		wager: null,
		final: null,
		wagerCells: [],
		finalWagers: {},
		finalAnswers: {},
		finalOrder: [],
		wagerBounds: null,
		options: { rounds: 1, final: false },
		available: { rounds2: false, final: false },
		...over
	};
}

describe('keymap', () => {
	test('M toggles the TV sound in every phase', () => {
		const phases: HostView['phase'][] = [
			'lobby',
			'board',
			'reading',
			'open',
			'answering',
			'revealed',
			'finished'
		];
		for (const phase of phases) {
			const km = createKeymap();
			expect(km.handle('m', view(phase), 0)).toEqual({ type: 'setSound', on: false });
			expect(km.handle('M', view(phase, { sound: { ...DEFAULT_SOUND, on: false } }), 0)).toEqual({
				type: 'setSound',
				on: true
			});
		}
	});

	test('M clears a pending column', () => {
		const km = createKeymap();
		km.handle('2', view('board'), 0);
		km.handle('m', view('board'), 10);
		expect(km.pending).toBeNull();
	});

	test('2 then 3 selects category 1 row 2', () => {
		const km = createKeymap();
		const v = view('board');
		expect(km.handle('2', v, 0)).toBeNull();
		expect(km.pending).toBe(2);
		expect(km.handle('3', v, 100)).toEqual({ type: 'select', cell: { category: 1, row: 2 } });
		expect(km.pending).toBeNull();
	});

	test('pending column expires after 1.5 s', () => {
		const km = createKeymap();
		const v = view('board');
		km.handle('2', v, 0);
		expect(km.pending).toBe(2);
		// just inside the window it still counts
		expect(km.handle('3', v, PENDING_MS - 1)).not.toBeNull();
		km.handle('2', v, 0);
		// after the window the digit starts a new column instead
		expect(km.handle('3', v, PENDING_MS + 1)).toBeNull();
		expect(km.pending).toBe(3);
		km.expire(PENDING_MS * 3);
		expect(km.pending).toBeNull();
	});

	test('escape clears a pending column on the board; digits outside range are ignored', () => {
		const km = createKeymap();
		const v = view('board');
		km.handle('4', v, 0);
		expect(km.handle('Escape', v, 10)).toBeNull();
		expect(km.pending).toBeNull();
		expect(km.handle('7', v, 20)).toBeNull();
		expect(km.pending).toBeNull();
		km.handle('1', v, 30);
		expect(km.handle('6', v, 40)).toBeNull(); // row 6 does not exist
		const small = view('board');
		small.board.categories = ['A', 'B', 'C'];
		expect(km.handle('5', small, 50)).toBeNull(); // only 3 columns
	});

	test('played cells and non-board phases do not select', () => {
		const km = createKeymap();
		const v = view('board');
		v.board.played[0]![0] = true;
		km.handle('1', v, 0);
		expect(km.handle('1', v, 10)).toBeNull();
		expect(km.handle('1', view('reading'), 20)).toBeNull();
		expect(km.pending).toBeNull();
	});

	test('space opens buzzers only in reading', () => {
		const km = createKeymap();
		expect(km.handle(' ', view('reading'), 0)).toEqual({ type: 'openBuzzers' });
		for (const p of ['board', 'open', 'answering', 'revealed', 'lobby'] as const)
			expect(km.handle(' ', view(p), 0)).toBeNull();
	});

	test('r/f judge only in answering', () => {
		const km = createKeymap();
		const a = view('answering');
		expect(km.handle('r', a, 0)).toEqual({ type: 'judge', correct: true });
		expect(km.handle('R', a, 0)).toEqual({ type: 'judge', correct: true });
		expect(km.handle('f', a, 0)).toEqual({ type: 'judge', correct: false });
		expect(km.handle('F', a, 0)).toEqual({ type: 'judge', correct: false });
		expect(km.handle('r', view('open'), 0)).toBeNull();
		expect(km.handle('f', view('revealed'), 0)).toBeNull();
	});

	test('escape reveals then returns to board', () => {
		const km = createKeymap();
		for (const p of ['reading', 'open', 'answering'] as const)
			expect(km.handle('Escape', view(p), 0)).toEqual({ type: 'reveal' });
		expect(km.handle('Escape', view('revealed'), 0)).toEqual({ type: 'backToBoard' });
		expect(km.handle('Escape', view('lobby'), 0)).toBeNull();
	});

	test('z undoes when possible', () => {
		const km = createKeymap();
		expect(km.handle('z', view('board'), 0)).toEqual({ type: 'undo' });
		expect(km.handle('Z', view('board', { canUndo: false }), 0)).toBeNull();
		// Ångra stays on in finished (R15): it undoes the early end or the last reveal step.
		expect(km.handle('z', view('finished'), 0)).toEqual({ type: 'undo' });
		expect(km.handle('z', view('finished', { canUndo: false }), 0)).toBeNull();
	});

	test('r/f name the player being judged (final review minor 6)', () => {
		const km = createKeymap();
		const a = view('answering', { answeringPlayerId: 'p1' });
		expect(km.handle('r', a, 0)).toEqual({ type: 'judge', correct: true, expect: 'p1' });
		expect(km.handle('f', a, 0)).toEqual({ type: 'judge', correct: false, expect: 'p1' });
	});

	test('r/f judge a wager clue and an unjudged final reveal step', () => {
		const km = createKeymap();
		const w = view('wagerAnswering', { answeringPlayerId: 'p2' });
		expect(km.handle('r', w, 0)).toEqual({ type: 'judge', correct: true, expect: 'p2' });
		const reveal = (correct: boolean | null) =>
			view('finalReveal', {
				final: {
					category: 'K',
					playerIds: [],
					question: 'Q',
					wageredIds: [],
					answeredIds: [],
					answer: 'A',
					reveal: { playerId: 'p3', answer: 'x', correct, wager: 50 }
				}
			});
		expect(km.handle('f', reveal(null), 0)).toEqual({
			type: 'judge',
			correct: false,
			expect: 'p3'
		});
		// already judged: the keys do nothing until "Nästa spelare"
		expect(km.handle('r', reveal(true), 0)).toBeNull();
		expect(km.handle('r', view('wager'), 0)).toBeNull();
		expect(km.handle('r', view('intermission'), 0)).toBeNull();
	});

	test('escape also reveals a wager clue', () => {
		const km = createKeymap();
		for (const p of ['wager', 'wagerAnswering'] as const)
			expect(km.handle('Escape', view(p), 0)).toEqual({ type: 'reveal' });
	});

	test('modifier-free only: unknown keys do nothing', () => {
		const km = createKeymap();
		expect(km.handle('x', view('answering'), 0)).toBeNull();
	});

	test('keys ignored when target is input', () => {
		const el = (tag: string, extra: Record<string, unknown> = {}) =>
			({ tagName: tag, ...extra }) as unknown as EventTarget;
		expect(isTypingTarget(el('INPUT'))).toBe(true);
		expect(isTypingTarget(el('TEXTAREA'))).toBe(true);
		expect(isTypingTarget(el('SELECT'))).toBe(true);
		expect(isTypingTarget(el('DIV', { isContentEditable: true }))).toBe(true);
		expect(isTypingTarget(el('BUTTON'))).toBe(false);
		expect(isTypingTarget(null)).toBe(false);
	});
});
