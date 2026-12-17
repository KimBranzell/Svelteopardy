import { expect, test } from 'vitest';
import { appleScriptString, fatalText } from './fatal.ts';
import { server } from '../lib/strings.ts';

test('permission errors name the data folder and point at Dokument', () => {
	for (const code of ['EACCES', 'EPERM', 'EROFS']) {
		const text = fatalText(
			Object.assign(new Error('x'), { code }),
			'/Users/a/Documents/Festquiz',
			'darwin'
		);
		expect(text).toBe(server.dataDenied('/Users/a/Documents/Festquiz', 'darwin'));
		expect(text).toContain('Dokument');
		expect(text).toContain('/Users/a/Documents/Festquiz');
	}
});

test('anything else becomes the generic start failure', () => {
	expect(fatalText(new Error('boom'), '/d')).toBe(server.startFailed('boom'));
	expect(fatalText('plain', '/d')).toBe(server.startFailed('plain'));
});

test('non-Mac platforms get text without Mac settings instructions', () => {
	const text = fatalText(
		Object.assign(new Error('x'), { code: 'EACCES' }),
		'C:\\Festquiz',
		'win32'
	);
	expect(text).toContain('C:\\Festquiz');
	expect(text).toContain('Kontrollera att mappen finns');
	expect(text).not.toContain('Systeminställningar');
});

test('appleScriptString escapes quotes and backslashes, keeps newlines', () => {
	expect(appleScriptString('a"b\\c')).toBe('"a\\"b\\\\c"');
	expect(appleScriptString('a\nb')).toBe('"a\nb"');
});
