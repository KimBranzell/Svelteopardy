// Starts a built Festquiz binary and checks that it serves: node scripts/smoke.mjs <binary>
// macOS: dist/Festquiz.app/Contents/MacOS/festquiz-server (festquiz there is the launcher).
import { spawn } from 'node:child_process';
import {
	closeSync,
	existsSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readSync,
	rmSync
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const TIMEOUT_MS = 30_000;
const posix = process.platform !== 'win32';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

const binary = process.argv[2] && resolve(process.argv[2]);
if (!binary || !existsSync(binary)) {
	console.error(`smoke: no binary at ${process.argv[2] ?? '(missing argument)'}`);
	process.exit(1);
}
function startsWithShebang(file) {
	const head = Buffer.alloc(2);
	const fd = openSync(file, 'r');
	try {
		readSync(fd, head, 0, 2, 0);
	} finally {
		closeSync(fd);
	}
	return head.toString() === '#!';
}
if (startsWithShebang(binary)) {
	// Festquiz.app's launcher backgrounds the server with no output to read.
	console.error(`smoke: ${binary} is a launcher script; pass the server binary`);
	console.error('  (on macOS: dist/Festquiz.app/Contents/MacOS/festquiz-server)');
	process.exit(1);
}

/** A port that is free right now on all interfaces, so the binary never meets another Festquiz. */
function freePort() {
	return new Promise((done, fail) => {
		const s = createServer();
		s.once('error', fail);
		s.listen(0, () => {
			const { port } = s.address();
			s.close(() => done(port));
		});
	});
}

const port = await freePort();
const dataDir = mkdtempSync(join(tmpdir(), 'festquiz-smoke-'));
const env = {
	...process.env,
	FESTQUIZ_NO_OPEN: '1',
	FESTQUIZ_DATA_DIR: dataDir,
	FESTQUIZ_PORT: String(port)
};

const child = spawn(binary, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.setEncoding('utf8').on('data', (d) => (output += d));
child.stderr.setEncoding('utf8').on('data', (d) => (output += d));
const exited = new Promise((done) => child.once('exit', (code, signal) => done({ code, signal })));
let stopping = false;

function fail(reason) {
	console.error(`smoke: FAIL: ${reason}`);
	if (output) console.error(`--- binary output ---\n${output.trimEnd()}`);
	if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
	rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
	process.exit(1);
}

const timer = setTimeout(() => fail(`timed out after ${TIMEOUT_MS / 1000} s`), TIMEOUT_MS);
child.once('error', (err) => fail(`could not start: ${err.message}`));
void exited.then(({ code, signal }) => {
	if (!stopping) fail(`exited early (code ${code}, signal ${signal})`);
});

async function run() {
	const url = await new Promise((done) => {
		const check = () => {
			// Whole lines only: a pipe read can end in the middle of the port.
			const m = output.match(/^Spelet körs på (http:\/\/localhost:\d+)\r?\n/m);
			if (m) done(m[1]);
		};
		child.stdout.on('data', check);
		check();
	});

	const infoRes = await fetch(`${url}/api/info`);
	if (!infoRes.ok) fail(`/api/info answered ${infoRes.status}`);
	const info = await infoRes.json();
	if (info.app !== 'festquiz') fail(`/api/info app is ${JSON.stringify(info.app)}`);
	if (info.version !== version) fail(`/api/info version ${info.version}, package.json ${version}`);

	const page = await fetch(`${url}/`);
	const type = page.headers.get('content-type') ?? '';
	if (page.status !== 200 || !type.startsWith('text/html')) {
		fail(`/ answered ${page.status} ${type}`);
	}
	if (!(await page.text()).includes('<html')) fail('/ is not an HTML page');

	stopping = true;
	if (posix) {
		process.kill(child.pid, 'SIGTERM');
		// Festquiz handles SIGTERM itself and exits 0.
		const { code, signal } = await exited;
		if (code !== 0) fail(`SIGTERM ended it with code ${code}, signal ${signal}`);
		// The SIGTERM handler must release the one-Festquiz-per-folder lock.
		if (existsSync(join(dataDir, 'festquiz.lock'))) fail('festquiz.lock left behind');
	} else {
		child.kill();
		await exited;
	}
	clearTimeout(timer);
	rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
	console.log(`smoke: ok, Festquiz ${info.version} served ${url}`);
}

// A failed fetch must not leave the binary running.
run().catch((err) => fail(err instanceof Error ? err.message : String(err)));
