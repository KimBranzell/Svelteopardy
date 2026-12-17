import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createGame } from '../../src/lib/game/machine.ts';
import { sampleGameBoard } from '../../src/lib/game/sampleBoard.ts';
import { Registry, type LiveGame } from '../../src/server/registry.ts';

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(1_000_000);
});
afterEach(() => vi.useRealTimers());

function setup() {
	const onChange = vi.fn();
	const save = vi.fn();
	const reg = new Registry({ onChange, save });
	return { reg, onChange, save };
}

function playing(reg: Registry) {
	const g = reg.create(sampleGameBoard);
	const code = g.state.code;
	const ids: string[] = [];
	for (const n of ['Anna', 'Bo']) {
		const r = reg.addPlayer(code, n);
		if ('error' in r) throw new Error(r.error);
		ids.push(r.playerId);
	}
	reg.dispatch(code, { type: 'start' });
	reg.dispatch(code, { type: 'select', cell: { category: 0, row: 0 } });
	return { code, ids };
}

test('open question auto-reveals at deadline via timer', () => {
	const { reg, onChange } = setup();
	const { code } = playing(reg);
	reg.dispatch(code, { type: 'openBuzzers' });
	expect(reg.get(code)!.state.phase.kind).toBe('open');
	onChange.mockClear();
	vi.advanceTimersByTime(10_000);
	expect(reg.get(code)!.state.phase.kind).toBe('revealed');
	expect(onChange).toHaveBeenCalledWith(code);
	reg.closeTimers();
});

test('timer cleared when phase leaves open', () => {
	const { reg } = setup();
	const { code, ids } = playing(reg);
	reg.dispatch(code, { type: 'openBuzzers' });
	vi.advanceTimersByTime(1000);
	reg.dispatch(code, { type: 'buzz', playerId: ids[0]! });
	expect(reg.get(code)!.state.phase.kind).toBe('answering');
	const version = reg.get(code)!.state.version;
	vi.advanceTimersByTime(30_000);
	expect(reg.get(code)!.state.phase.kind).toBe('answering');
	expect(reg.get(code)!.state.version).toBe(version);
	expect(vi.getTimerCount()).toBe(0);
});

test('addPlayer reclaims disconnected player by name', () => {
	const { reg } = setup();
	const g = reg.create(sampleGameBoard);
	const code = g.state.code;
	const first = reg.addPlayer(code, 'Anna');
	if ('error' in first) throw new Error(first.error);
	reg.dispatch(code, { type: 'setConnected', playerId: first.playerId, connected: false });
	const again = reg.addPlayer(code, ' anna ');
	if ('error' in again) throw new Error(again.error);
	expect(again.playerId).toBe(first.playerId);
	expect(again.secret).not.toBe(first.secret);
	const secrets = Object.values(reg.get(code)!.secrets.players);
	expect(secrets).toEqual([again.secret]);
	expect(reg.get(code)!.state.players).toHaveLength(1);
});

test('addPlayer rejects name of connected player', () => {
	const { reg } = setup();
	const code = reg.create(sampleGameBoard).state.code;
	reg.addPlayer(code, 'Anna');
	expect(reg.addPlayer(code, 'anna')).toEqual({ error: 'nameTaken' });
	expect(Object.keys(reg.get(code)!.secrets.players)).toHaveLength(1);
});

test('addPlayer on unknown game, invalid name', () => {
	const { reg } = setup();
	expect(reg.addPlayer('ZZZZ', 'Anna')).toEqual({ error: 'unknownGame' });
	const code = reg.create(sampleGameBoard).state.code;
	expect(reg.addPlayer(code, '   ')).toEqual({ error: 'invalidName' });
	expect(Object.keys(reg.get(code)!.secrets.players)).toHaveLength(0);
});

test('removePlayer deletes secret only when accepted', () => {
	const { reg } = setup();
	const code = reg.create(sampleGameBoard).state.code;
	const r = reg.addPlayer(code, 'Anna');
	if ('error' in r) throw new Error(r.error);
	expect(reg.removePlayer(code, 'nope').error).toBe('unknownPlayer');
	expect(reg.get(code)!.secrets.players[r.playerId]).toBe(r.secret);
	expect(reg.removePlayer(code, r.playerId).error).toBeUndefined();
	expect(reg.get(code)!.secrets.players[r.playerId]).toBeUndefined();
});

test('codes unique across live games', () => {
	const { reg } = setup();
	const codes = new Set<string>();
	for (let i = 0; i < 200; i++) codes.add(reg.create(sampleGameBoard).state.code);
	expect(codes.size).toBe(200);
	expect(reg.all()).toHaveLength(200);
});

test('create sets host secret and updatedAt', () => {
	const { reg } = setup();
	const g = reg.create(sampleGameBoard);
	expect(g.secrets.host).toMatch(/^[0-9a-f-]{36}$/);
	expect(g.updatedAt).toBe(1_000_000);
	expect(reg.get(g.state.code)).toBe(g);
});

test('save called on every version change and after create', () => {
	const { reg, save } = setup();
	const code = reg.create(sampleGameBoard).state.code;
	expect(save).toHaveBeenCalledTimes(1);
	reg.addPlayer(code, 'Anna');
	expect(save).toHaveBeenCalledTimes(2);
	reg.dispatch(code, { type: 'start' }); // rejected: no change
	expect(save).toHaveBeenCalledTimes(2);
	expect(save.mock.calls[1]![0]).toHaveLength(1);
});

test('dispatch on unknown game throws (callers check get() first)', () => {
	const { reg } = setup();
	expect(() => reg.dispatch('ZZZZ', { type: 'tick' })).toThrow(/unknown game/);
});

test('R14: early buzz stores penalty, notifies and saves despite error', () => {
	const { reg, onChange, save } = setup();
	const { code, ids } = playing(reg);
	onChange.mockClear();
	save.mockClear();
	const r = reg.dispatch(code, { type: 'buzz', playerId: ids[0]! });
	expect(r.error).toBe('tooEarly');
	expect(reg.get(code)!.state.penalizedUntil[ids[0]!]).toBeGreaterThan(0);
	expect(onChange).toHaveBeenCalledWith(code);
	expect(save).toHaveBeenCalledTimes(1);
});

test('R16: version changes bump updatedAt', () => {
	const { reg } = setup();
	const code = reg.create(sampleGameBoard).state.code;
	vi.setSystemTime(2_000_000);
	reg.addPlayer(code, 'Anna');
	expect(reg.get(code)!.updatedAt).toBe(2_000_000);
});

function stored(code: string, updatedAt: number, finished = false): LiveGame {
	const state = createGame(code, sampleGameBoard);
	if (finished) state.phase = { kind: 'finished' };
	return { state, secrets: { host: 'h', players: {}, pairTokens: [] }, updatedAt };
}

test('R16: load prunes finished >2h and idle >12h', () => {
	const { reg } = setup();
	const H = 3_600_000;
	const now = 1_000_000 + 20 * H;
	vi.setSystemTime(now);
	reg.load([
		stored('AAAA', now - 3 * H, true), // finished, old → dropped
		stored('BBBB', now - 1 * H, true), // finished, recent → kept
		stored('CCCC', now - 13 * H), // idle → dropped
		stored('DDDD', now - 11 * H) // kept
	]);
	expect(
		reg
			.all()
			.map((g) => g.state.code)
			.sort()
	).toEqual(['BBBB', 'DDDD']);
	reg.closeTimers();
});

test('R16: create prunes too', () => {
	const { reg } = setup();
	const H = 3_600_000;
	reg.load([stored('AAAA', 1_000_000 - 11 * H)]);
	vi.setSystemTime(1_000_000 + 2 * H);
	reg.create(sampleGameBoard);
	expect(reg.get('AAAA')).toBeUndefined();
});

test('a throwing save does not break dispatch/addPlayer; onChange still fires', () => {
	const onChange = vi.fn();
	const onError = vi.fn();
	const reg = new Registry({
		onChange,
		onError,
		save: () => {
			throw new Error('disk full');
		}
	});
	const code = reg.create(sampleGameBoard).state.code;
	const r = reg.addPlayer(code, 'Anna');
	expect('secret' in r).toBe(true);
	expect(onChange).toHaveBeenCalledWith(code);
	expect(onError).toHaveBeenCalled();
});

test('a throwing onChange still saves', () => {
	const save = vi.fn();
	const reg = new Registry({
		onChange: () => {
			throw new Error('broadcast');
		},
		onError: () => {},
		save
	});
	const code = reg.create(sampleGameBoard).state.code;
	save.mockClear();
	expect('secret' in reg.addPlayer(code, 'Anna')).toBe(true);
	expect(save).toHaveBeenCalledTimes(1);
});

test('timer firing 1 ms early re-arms and still reveals', () => {
	let lag = 0;
	const reg = new Registry({ onChange: () => {}, now: () => Date.now() - lag });
	const code = playing(reg).code;
	reg.dispatch(code, { type: 'openBuzzers' });
	lag = 1;
	vi.advanceTimersByTime(10_000); // first fire: injected now is 1 ms short
	expect(reg.get(code)!.state.phase.kind).toBe('open');
	lag = 0;
	vi.advanceTimersByTime(1);
	expect(reg.get(code)!.state.phase.kind).toBe('revealed');
	reg.closeTimers();
});

test('R17: load marks every restored player disconnected', () => {
	const { reg } = setup();
	const code = playing(reg).code;
	const saved = JSON.parse(JSON.stringify(reg.all()));
	reg.closeTimers();
	const fresh = new Registry({ onChange: () => {} });
	fresh.load(saved);
	expect(fresh.get(code)!.state.players.every((p) => !p.connected)).toBe(true);
	expect('playerId' in fresh.addPlayer(code, 'anna')).toBe(true);
	fresh.closeTimers();
});
