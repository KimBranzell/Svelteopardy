import { expect, test } from 'vitest';
import { isLocalHostname, resolveLan } from './lan.ts';

test('local hostnames', () => {
	for (const h of ['localhost', '127.0.0.1', '::1', '[::1]']) expect(isLocalHostname(h)).toBe(true);
	expect(isLocalHostname('192.168.1.5')).toBe(false);
});

test('lan base: stored choice, first, or origin fallback', () => {
	const urls = ['http://10.0.0.2:4747', 'http://192.168.1.5:4747'];
	expect(resolveLan(urls, urls[1]!, 'http://localhost:4747').base).toBe(urls[1]);
	expect(resolveLan(urls, 'http://gone:1', 'http://localhost:4747').base).toBe(urls[0]);
	expect(resolveLan(urls, null, 'x').fallback).toBe(false);
	expect(resolveLan([], null, 'http://localhost:4747')).toEqual({
		urls: [],
		base: 'http://localhost:4747',
		fallback: true
	});
});
