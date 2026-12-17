import { describe, expect, it } from 'vitest';
import type { MyStatus, PlayerView } from '../game/view.ts';
import { buzzerLabel } from './buzzer.ts';

function view(status: MyStatus, extra: Partial<PlayerView> = {}): PlayerView {
	return {
		role: 'player',
		code: 'KXTP',
		version: 1,
		serverNow: 1000,
		phase: status === 'open' ? 'open' : 'reading',
		me: { id: 'p1', name: 'Anna', score: 0, connected: true, rank: 1 },
		players: [],
		status,
		canBuzz: status === 'open',
		penalizedUntil: null,
		clue: null,
		deadline: null,
		timedOut: false,
		timing: { buzzMs: 10000, answerMs: 15000 },
		answeringName: null,
		round: 0,
		roundCount: 1,
		controlId: null,
		wager: null,
		final: null,
		hasControl: false,
		prompt: null,
		...extra
	};
}

describe('buzzerLabel', () => {
	it('reading is Låst', () => {
		expect(buzzerLabel(view('locked'), false, 1000, 0)).toMatchObject({
			label: 'Låst',
			enabled: false
		});
	});
	it('open is Buzza! and enabled', () => {
		expect(buzzerLabel(view('open'), false, 1000, 0)).toMatchObject({
			label: 'Buzza!',
			enabled: true
		});
	});
	it('sending overrides and disables', () => {
		expect(buzzerLabel(view('open'), true, 1000, 0)).toMatchObject({
			label: 'Skickar…',
			enabled: false
		});
	});
	it('penalized is Spärrad while the penalty lasts', () => {
		const v = view('penalized', { phase: 'open', penalizedUntil: 1500 });
		expect(buzzerLabel(v, false, 1000, 0)).toMatchObject({ label: 'Spärrad', enabled: false });
	});
	it('penalty expiry reopens the buzzer without a new view', () => {
		const open = view('penalized', { phase: 'open', penalizedUntil: 1500 });
		expect(buzzerLabel(open, false, 1600, 0)).toMatchObject({
			label: 'Buzza!',
			enabled: true,
			status: 'open'
		});
		expect(buzzerLabel(open, false, 1000, 0).status).toBe('penalized');
		const reading = view('penalized', { phase: 'reading', penalizedUntil: 1500 });
		expect(buzzerLabel(reading, false, 1600, 0)).toMatchObject({
			label: 'Låst',
			enabled: false,
			status: 'locked'
		});
	});
	it('uses the server clock offset for the penalty', () => {
		const v = view('penalized', { phase: 'open', penalizedUntil: 1500 });
		expect(buzzerLabel(v, false, 1000, 600).label).toBe('Buzza!');
	});
	it('answering is Du svarar!', () => {
		expect(buzzerLabel(view('answering'), false, 1000, 0)).toMatchObject({
			label: 'Du svarar!',
			enabled: false
		});
	});
	it('otherAnswering names the player', () => {
		const v = view('otherAnswering', { answeringName: 'Bertil' });
		expect(buzzerLabel(v, false, 1000, 0)).toMatchObject({
			label: 'Bertil svarar',
			enabled: false
		});
	});
	it('lockedOut', () => {
		expect(buzzerLabel(view('lockedOut'), false, 1000, 0)).toMatchObject({
			label: 'Utelåst på den här frågan',
			enabled: false
		});
	});
	it('idle', () => {
		expect(buzzerLabel(view('idle'), false, 1000, 0)).toMatchObject({
			label: 'Vänta på nästa fråga',
			enabled: false
		});
	});
	it('finished game is not a wait state', () => {
		const v = view('idle', { phase: 'finished' });
		expect(buzzerLabel(v, false, 1000, 0).label).toBe('Spelet är slut');
	});
	it('my answer time running out shows Tiden ute (spec §1)', () => {
		const v = view('answering', { phase: 'answering', deadline: 5000 });
		expect(buzzerLabel(v, false, 4999, 0).label).toBe('Du svarar!');
		expect(buzzerLabel(v, false, 4000, 1000)).toMatchObject({ label: 'Tiden ute', enabled: false });
	});
	it('a question closed by the timer shows Tiden ute', () => {
		const v = view('idle', { phase: 'revealed', timedOut: true });
		expect(buzzerLabel(v, false, 0, 0).label).toBe('Tiden ute');
		expect(buzzerLabel({ ...v, timedOut: false }, false, 0, 0).label).toBe('Vänta på nästa fråga');
	});
});
