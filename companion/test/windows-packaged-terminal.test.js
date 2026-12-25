'use strict';
// A separate acceptance lane for the real unsigned Windows PR executable.
// Playwright's local Electron harness invokes the shipped menu handler and
// interacts with the shipped renderer. No fake bridge, production flags,
// remote session, provider, external server or published release.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

async function until(fn, label, timeout = 25_000) {
  const end = Date.now() + timeout;
  do {
    const value = await fn();
    if (value) return value;
    await sleep(200);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + label);
}
function pidGone(pid) {
  try { process.kill(pid, 0); return false; }
  catch (e) { if (e.code === 'ESRCH') return true; throw e; }
}

test('Windows packaged owner terminal | CMD, PowerShell, output, exit and Stop', { timeout: 240_000 }, async t => {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.SKLUBOT_WINDOWS_PACKAGED_TERMINAL_TEST, '1');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(process.env.GITHUB_EVENT_NAME, 'pull_request');
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  assert.equal(event.pull_request.head.repo.full_name, process.env.GITHUB_REPOSITORY);
  const { _electron } = require('playwright');
  const { FakeServer } = require('./fake-server');
  const server = new FakeServer();
  const exe = path.resolve(__dirname, '../dist/win-unpacked/Sklubot.exe');
  assert.ok(fs.existsSync(exe), 'Build the actual Windows package first');
  const profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'ollobu-pty-'));
  let app;
  t.after(async () => {
    if (app) {
      const child = app.process();
      try {
        await Promise.race([app.close(), sleep(8000).then(() => { throw new Error('close timeout'); })]);
      } catch {
        if (child.exitCode === null && child.signalCode === null)
          execFileSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', timeout: 10000 });
      }
    }
    await server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });
  await server.start();
  const env = { ...process.env, SKLUBOT_DATA_DIR: profile, SKLUBOT_NO_UPDATE_CHECK: '1',
    SKLUBOT_DEFAULT_SERVER: server.url, SKLUBOT_RELAIS_SERVER: server.url };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.SKLUBOT_RELAIS_TEST_AUTOCONFIRM;
  app = await _electron.launch({ executablePath: exe, args: [], env, timeout: 65_000 });
  await until(() => app.evaluate(({ app, Menu }) => {
    if (!app.isPackaged) throw new Error('Not the packaged app');
    return Menu.getApplicationMenu()?.items.some(i => i.submenu?.items.some(j => j.label === 'Terminal Windows'));
  }), 'native application menu', 55_000);
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const item = Menu.getApplicationMenu().items.flatMap(i => i.submenu?.items || [])
      .find(i => i.label === 'Terminal Windows');
    if (!item || !item.enabled) throw new Error('Missing terminal menu item');
    item.click(item, BrowserWindow.getFocusedWindow(), {});
  });
  const page = await until(() => app.windows().find(w => w.url().endsWith('/owner-terminal.html')), 'terminal window');
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.locator('.xterm-helper-textarea').waitFor({ state: 'attached' });
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  const waitStatus = (value) => page.waitForFunction(v => document.querySelector('#status')?.textContent.includes(v), value, {timeout: 20000});
  const snapshot = () => page.locator('.xterm-rows').textContent();
  const output = (expected) => until(async () => (await snapshot()).includes(expected), 'rendered PTY output ' + expected);
  const type = async command => {
    await page.locator('.xterm-helper-textarea').focus();
    await page.keyboard.type(command);
    await page.keyboard.press('Enter');
  };
  const open = async kind => {
    await page.locator('#shell').selectOption(kind);
    await page.locator('#start').click();
    await waitStatus('ConPTY active');
    assert.equal(await page.locator('#stop').isEnabled(), true);
  };
  await open('cmd');
  // The result is deliberately absent from the typed command, so input echo
  // alone cannot satisfy the output check.
  await type('set /a 7321+841');
  await output('8162');
  await type('exit /b 7');
  await waitStatus('code 7');
  await open('powershell');
  await type('[Console]::WriteLine(7321+842)');
  await output('8163');
  await type('exit 9');
  await waitStatus('code 9');
  await open('powershell');
  await type("[Console]::WriteLine(('OLLOBU_PID:'+ $PID))");
  const pid = await until(async () => {
    const match = (await snapshot()).match(/OLLOBU_PID:(\d+)/);
    return match && Number(match[1]);
  }, 'real PowerShell PID in rendered output');
  assert.ok(pid > 0 && !pidGone(pid));
  await page.locator('#stop').click();
  await waitStatus('Session terminée');
  await until(() => pidGone(pid), 'PowerShell process exit');
  assert.equal(await page.locator('#start').isEnabled(), true);
  assert.deepEqual(errors, []);
  t.diagnostic('Shipped menu handler, sandboxed renderer, native CMD/PowerShell output and exits, Stop with real PID disappearance verified');
});
