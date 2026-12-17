import { expect, test, vi } from 'vitest';
import { createKeepAwake, type KeepAwakeEnv } from './keepawake.ts';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function env(over: Partial<KeepAwakeEnv> = {}) {
	let visible = true;
	let onVisible: () => void = () => {};
	const releaseFns: (() => void)[] = [];
	const request = vi.fn(async () => ({
		release: async () => {},
		addEventListener: (_: 'release', fn: () => void) => void releaseFns.push(fn)
	}));
	const e = {
		wakeLock: { request },
		playVideo: vi.fn(),
		visible: () => visible,
		onVisible: (fn: () => void) => (onVisible = fn),
		...over
	};
	return {
		e,
		request,
		releaseFns,
		show: () => {
			visible = true;
			onVisible();
		},
		hide: () => {
			visible = false;
			releaseFns.forEach((f) => f());
		}
	};
}

test('uses Wake Lock when available and does not start the video', async () => {
	const t = env();
	const wake = createKeepAwake(t.e);
	wake();
	wake();
	await flush();
	expect(t.request).toHaveBeenCalledOnce();
	expect(t.request).toHaveBeenCalledWith('screen');
	expect(t.e.playVideo).not.toHaveBeenCalled();
});

test('falls back to the video without navigator.wakeLock', () => {
	const t = env({ wakeLock: undefined });
	createKeepAwake(t.e)();
	expect(t.e.playVideo).toHaveBeenCalledOnce();
});

test('falls back to the video when the request is denied', async () => {
	const t = env({
		wakeLock: { request: vi.fn().mockRejectedValue(new Error('NotAllowedError')) }
	});
	createKeepAwake(t.e)();
	await flush();
	expect(t.e.playVideo).toHaveBeenCalledOnce();
});

test('re-acquires when the page becomes visible after the browser released the lock', async () => {
	const t = env();
	createKeepAwake(t.e)();
	await flush();
	t.hide();
	t.show();
	await flush();
	expect(t.request).toHaveBeenCalledTimes(2);
});

test('does not request while hidden or while a lock is held', async () => {
	const t = env();
	createKeepAwake(t.e)();
	await flush();
	t.show(); // still held
	await flush();
	expect(t.request).toHaveBeenCalledOnce();
});
