'use strict';
/* Startup test of the PACKAGED desktop app, on the platform it was built for (Windows, macOS, Linux).
   Run by .github/workflows/desktop.yml right after electron-builder, on each native runner: a build that cannot
   start fails the job (and so the release), it is never published.

   What it proves: the packaged executable starts, Chromium initialises its profile in the app's data folder
   ("Local State", written by Chromium at startup), the app keeps running for STAY_MS without exiting, and no
   renderer crash is logged (app-window.js logs "desktop.renderer.gone" with SKLUBOT_RELAIS_DEBUG=1).
   What it does not prove: anything about pairing, the relay, or the look of the window (Linux end-to-end tests).

   Usage: node test/smoke-start.js [path to the executable]   (default: the unpacked build in dist/ for this OS) */
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const START_MS = 90_000; // a cold first start on a CI runner (macOS universal, Windows Defender scan) can be slow
const STAY_MS = 15_000;

function defaultExecutable() {
  const dist = path.join(ROOT, 'dist');
  if (process.platform === 'win32') return path.join(dist, 'win-unpacked', 'Sklubot.exe');
  if (process.platform === 'darwin') {
    // electron-builder names the folder after the arch: mac-universal (our config), mac-arm64 or mac.
    for (const d of ['mac-universal', 'mac-arm64', 'mac']) {
      const p = path.join(dist, d, `${require('../package.json').productName}.app`, 'Contents', 'MacOS', require('../package.json').productName);
      if (fs.existsSync(p)) return p;
    }
    return path.join(dist, 'mac-universal', `${require('../package.json').productName}.app`, 'Contents', 'MacOS', require('../package.json').productName);
  }
  return path.join(dist, 'linux-unpacked', 'sklubot'); // "executableName" in package.json
}

function killTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* already gone */ }
}

async function main() {
  const exe = path.resolve(process.argv[2] || defaultExecutable());
  if (!fs.existsSync(exe)) throw new Error(`no packaged executable at ${exe} (build it first)`);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-smoke-'));
  const env = { ...process.env, SKLUBOT_DATA_DIR: dataDir, SKLUBOT_RELAIS_DEBUG: '1', SKLUBOT_NO_UPDATE_CHECK: '1' };
  delete env.SKLUBOT_RELAIS_SERVER;
  delete env.ELECTRON_RUN_AS_NODE;
  // Linux only, as test/e2e/helpers.js does: --no-sandbox. The unpacked folder has no setuid chrome-sandbox (the .deb
  // sets it at install), and both a root container and Ubuntu 24.04's restricted unprivileged user namespaces stop
  // Chromium's sandbox there. This test is about starting, not about the sandbox; Windows and macOS keep theirs.
  const args = process.platform === 'linux' ? ['--no-sandbox'] : [];
  console.log(`starting ${exe} (data: ${dataDir})`);
  const child = spawn(exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  let exited = null;
  child.on('exit', (code, signal) => { exited = { code, signal }; });
  child.on('error', (e) => { exited = { code: null, signal: null, error: e.message }; });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (why) => { killTree(child); console.error(`FAIL: ${why}\n--- app output ---\n${output}`); process.exitCode = 1; };
  const localState = path.join(dataDir, 'Local State');
  const t0 = Date.now();
  while (!fs.existsSync(localState)) {
    if (exited) return fail(`the app exited during startup ${JSON.stringify(exited)}`);
    if (Date.now() - t0 > START_MS) return fail(`no "Local State" in the data folder after ${START_MS / 1000} s`);
    await sleep(250);
  }
  console.log(`profile initialised after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await sleep(STAY_MS);
  if (exited) return fail(`the app exited ${STAY_MS / 1000} s after startup ${JSON.stringify(exited)}`);
  if (/desktop\.renderer\.gone/.test(output)) return fail('a renderer process crashed');
  killTree(child);
  try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* files still held on Windows */ }
  console.log(`OK: the packaged app started and was still running ${STAY_MS / 1000} s later`);
}

main().catch((e) => { console.error(`FAIL: ${e.message}`); process.exitCode = 1; });
