import { expect, test } from 'vitest';
import { fatalText } from './fatal.ts';
import { server } from '../lib/strings.ts';

test('permission errors name the data folder and point at Dokument', () => {
	for (const code of ['EACCES', 'EPERM', 'EROFS']) {
		const text = fatalText(Object.assign(new Error('x'), { code }), '/Users/a/Documents/Festquiz');
		expect(text).toBe(server.dataDenied('/Users/a/Documents/Festquiz'));
		expect(text).toContain('Dokument');
		expect(text).toContain('/Users/a/Documents/Festquiz');
	}
});

test('anything else becomes the generic start failure', () => {
	expect(fatalText(new Error('boom'), '/d')).toBe(server.startFailed('boom'));
	expect(fatalText('plain', '/d')).toBe(server.startFailed('plain'));
});
