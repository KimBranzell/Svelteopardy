import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const win = process.platform === 'win32';
const out = join('dist', win ? 'festquiz.exe' : 'festquiz');

function walk(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
	);
}

const assets = Object.fromEntries(
	walk('build').map((f) => [relative('build', f).split(sep).join('/'), f])
);

writeFileSync(
	'dist/sea-config.json',
	JSON.stringify(
		{
			main: 'dist/server.cjs',
			output: 'dist/sea-prep.blob',
			disableExperimentalSEAWarning: true,
			assets
		},
		null,
		'\t'
	)
);
rmSync(out, { force: true });

const hasBuildSea = execFileSync(process.execPath, ['--help']).toString().includes('--build-sea');
if (hasBuildSea) {
	// Node >= 25.5: writes a copy of the node binary with the blob injected.
	writeFileSync(
		'dist/sea-config.json',
		JSON.stringify(
			{ main: 'dist/server.cjs', output: out, disableExperimentalSEAWarning: true, assets },
			null,
			'\t'
		)
	);
	execFileSync(process.execPath, ['--build-sea', 'dist/sea-config.json'], { stdio: 'inherit' });
} else {
	execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea-config.json'], {
		stdio: 'inherit'
	});
	copyFileSync(process.execPath, out);
	const mac = process.platform === 'darwin';
	if (mac) execFileSync('codesign', ['--remove-signature', out]);
	execFileSync(
		'npx',
		[
			'--yes',
			'postject',
			out,
			'NODE_SEA_BLOB',
			'dist/sea-prep.blob',
			'--sentinel-fuse',
			'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
			...(mac ? ['--macho-segment-name', 'NODE_SEA'] : [])
		],
		{ stdio: 'inherit' }
	);
}
if (process.platform === 'darwin') execFileSync('codesign', ['--sign', '-', out]);
if (process.platform === 'darwin') {
	// Finder double-click: .command files open in Terminal; exec so closing the window kills the server.
	const launcher = join('dist', 'Festquiz.command');
	writeFileSync(launcher, '#!/bin/bash\ncd "$(dirname "$0")"\nclear\nexec ./festquiz\n');
	chmodSync(launcher, 0o755);
}
console.log(`Built ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
