import { execFileSync } from 'node:child_process';
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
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
console.log(`Built ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
if (process.platform === 'darwin') buildMacApp();

/**
 * dist/Festquiz.app: a launcher, the SEA binary, an icon and an Info.plist. No Dock icon or
 * window (LSUIElement). The launcher (scripts/mac-launcher.c, a universal binary) starts the
 * server detached and exits at once: a server that stayed the app's own process would count
 * as "running" to LaunchServices, and a second double-click would then fail (-600) instead
 * of opening the browser.
 */
function buildMacApp() {
	const BUNDLE_ID = 'io.github.kimbranzell.festquiz';
	const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
	const app = join('dist', 'Festquiz.app');
	const contents = join(app, 'Contents');
	rmSync(app, { recursive: true, force: true });
	rmSync(join('dist', 'Festquiz.command'), { force: true }); // launcher from before the .app
	mkdirSync(join(contents, 'MacOS'), { recursive: true });
	mkdirSync(join(contents, 'Resources'));
	const server = join(contents, 'MacOS', 'festquiz-server');
	copyFileSync(out, server);
	chmodSync(server, 0o755);
	const launcher = join(contents, 'MacOS', 'festquiz');
	// Output goes to ~/Library/Logs/Festquiz.log (Console.app shows it), appended per start.
	execFileSync('cc', [
		'-arch',
		'arm64',
		'-arch',
		'x86_64',
		'-O2',
		'-Wall',
		'-Werror',
		'-mmacosx-version-min=13.5',
		'-o',
		launcher,
		join('scripts', 'mac-launcher.c')
	]);

	const iconset = join('dist', 'Festquiz.iconset');
	rmSync(iconset, { recursive: true, force: true });
	mkdirSync(iconset);
	const png = (px, name) => {
		const args = ['-z', `${px}`, `${px}`, 'assets/icon-1024.png', '--out', join(iconset, name)];
		execFileSync('sips', args, { stdio: 'ignore' });
	};
	for (const px of [16, 32, 128, 256, 512]) {
		png(px, `icon_${px}x${px}.png`);
		png(px * 2, `icon_${px}x${px}@2x.png`);
	}
	execFileSync('iconutil', [
		'-c',
		'icns',
		iconset,
		'-o',
		join(contents, 'Resources', 'Festquiz.icns')
	]);
	rmSync(iconset, { recursive: true, force: true });

	const keys = {
		CFBundleName: 'Festquiz',
		CFBundleDisplayName: 'Festquiz',
		CFBundleIdentifier: BUNDLE_ID,
		CFBundleExecutable: 'festquiz',
		CFBundleIconFile: 'Festquiz',
		CFBundlePackageType: 'APPL',
		CFBundleShortVersionString: version,
		CFBundleVersion: version,
		LSUIElement: true,
		LSMinimumSystemVersion: '13.5',
		// The launcher is universal but the server is not: run the launcher as the server's
		// architecture, so an Intel build on Apple silicon gets the Rosetta prompt.
		LSArchitecturePriority: [process.arch === 'arm64' ? 'arm64' : 'x86_64'],
		NSDocumentsFolderUsageDescription:
			'Festquiz sparar frågebanken och pågående spel i mappen Dokument.'
	};
	const xml = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const entries = Object.entries(keys)
		.map(
			([k, v]) =>
				`\t<key>${k}</key>\n\t${
					v === true
						? '<true/>'
						: Array.isArray(v)
							? `<array>${v.map((x) => `<string>${xml(x)}</string>`).join('')}</array>`
							: `<string>${xml(v)}</string>`
				}`
		)
		.join('\n');
	writeFileSync(
		join(contents, 'Info.plist'),
		`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries}
</dict>
</plist>
`
	);
	// Last: signing seals Info.plist and the resources. The launcher is the bundle's main
	// executable, so signing the bundle signs it; the server is signed on its own first.
	execFileSync('codesign', ['--force', '--sign', '-', server]);
	execFileSync('codesign', ['--force', '--sign', '-', app]);
	console.log(`Built ${app}`);
}
