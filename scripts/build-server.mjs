import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

await build({
	entryPoints: ['src/server/main.ts'],
	bundle: true,
	platform: 'node',
	format: 'cjs',
	target: 'node22',
	outfile: 'dist/server.cjs',
	external: ['bufferutil', 'utf-8-validate'],
	// import.meta is empty in CJS output; main.ts only touches it in the ESM branch.
	define: {
		'import.meta.url': 'undefined',
		__FESTQUIZ_VERSION__: JSON.stringify(version)
	},
	logLevel: 'info'
});
