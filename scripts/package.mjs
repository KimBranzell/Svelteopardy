// Builds Festquiz and writes this platform's release file to dist/release/.
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const win = process.platform === 'win32';

// One command string through the shell: pnpm is a .cmd shim on Windows.
execSync('pnpm build:sea', { stdio: 'inherit' });

const release = join('dist', 'release');
rmSync(release, { recursive: true, force: true });
mkdirSync(release, { recursive: true });

function requireX64(platform) {
	if (process.arch !== 'x64') {
		throw new Error(`no release name for ${platform} on ${process.arch}`);
	}
}

let file;
if (process.platform === 'darwin') {
	const arch = { arm64: 'mac-arm64', x64: 'mac-intel' }[process.arch];
	if (!arch) throw new Error(`no release name for macOS on ${process.arch}`);
	file = join(release, `Festquiz-${version}-${arch}.zip`);
	execFileSync('ditto', [
		'-c',
		'-k',
		'--sequesterRsrc',
		'--keepParent',
		join('dist', 'Festquiz.app'),
		file
	]);
} else if (win) {
	requireX64('Windows');
	file = join(release, `Festquiz-${version}-windows-x64.exe`);
	copyFileSync(join('dist', 'festquiz.exe'), file);
} else if (process.platform === 'linux') {
	requireX64('Linux');
	file = join(release, `Festquiz-${version}-linux-x64.tar.gz`);
	execFileSync('tar', ['-czf', file, '-C', 'dist', 'festquiz']);
} else {
	throw new Error(`no release for ${process.platform}`);
}
console.log(`Packaged ${file}`);
