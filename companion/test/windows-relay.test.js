'use strict';
// Run *only* on an ephemeral GitHub-hosted Windows PR worker, after dist:win.
// Both target-app and the packaged client use fresh profiles. No OS-wide shortcuts,
// unrestricted desktop screenshots, account data, external model or debug port.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: sleep } = require('node:timers/promises');

// Exercise the app's local UI. Require the exact launched process, the per-test
// marker and a single enabled button. Never click by screen position on a prompt.
const localUI = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$owned = [System.Windows.Automation.PropertyCondition]::new(
  [System.Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$env:TEST_RELAY_PID)
$labels = if ($env:TEST_RELAY_STAGE -eq 'once') { @('Autoriser cette fois', 'Allow this time') } else { @('Stop') }
$deadline = [DateTime]::UtcNow.AddSeconds(25)
while ([DateTime]::UtcNow -lt $deadline) {
  $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $owned)
  foreach ($window in $windows) {
    try {
      if ($window.Current.Name -notin @('Sklubot Relais','Sklubot Relay')) { continue }
      $nodes = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $markerFound = $false
      $buttons = @()
      foreach ($node in $nodes) {
        $state = $node.Current
        if ($state.Name -like ('*' + $env:TEST_RELAY_MARKER + '*')) { $markerFound = $true }
        if ($state.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
          $state.IsEnabled -and !$state.IsOffscreen -and $state.Name -in $labels) { $buttons += $node }
      }
      if ($markerFound -and $buttons.Count -eq 1) {
        $buttons[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        exit 0
      }
    } catch [System.Windows.Automation.ElementNotAvailableException] { continue }
  }
  Start-Sleep -Milliseconds 250
}
throw "The expected local test control was unavailable in the packaged app"
`;

function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  try { execFileSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', timeout: 10_000 }); }
  catch { if (child.exitCode === null) child.kill(); }
}

async function until(probe, label, timeout = 20_000) {
  const end = Date.now() + timeout;
  do {
    const value = await probe();
    if (value) return value;
    await sleep(200);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + label);
}

test('Windows packaged Relay | local one-time grant, target input, Stop and lock', { timeout: 220_000 }, async t => {
  // A misconfigured step must fail before spawning or importing desktop components.
  assert.equal(process.env.SKLUBOT_WINDOWS_RELAY_TEST, '1');
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(process.env.GITHUB_EVENT_NAME, 'pull_request');
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  assert.equal(event.pull_request.head.repo.full_name, process.env.GITHUB_REPOSITORY);
  const { FakeServer } = require('./fake-server');
  const server = new FakeServer();
  const marker = 'Atlas' + randomBytes(5).toString('hex');
  const bot = { id: 'win-fixture', name: marker };
  const root = path.resolve(__dirname, '..');
  const exe = path.join(root, 'dist', 'win-unpacked', 'Sklubot.exe');
  assert.ok(fs.existsSync(exe), 'Build the Windows package first');
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'relay-win-'));
  const log = path.join(dir, 'target.jsonl');
  for (const profile of ['client', 'target']) fs.mkdirSync(path.join(dir, profile));
  const env = { ...process.env, SKLUBOT_NO_UPDATE_CHECK: '1' };
  delete env.SKLUBOT_RELAIS_TEST_AUTOCONFIRM;
  delete env.ELECTRON_RUN_AS_NODE;
  let client, target;
  t.after(async () => {
    stopChild(client);
    stopChild(target);
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });
  const launched = (cmd, args, extra) => {
    const child = spawn(cmd, args, { stdio: 'ignore', env: { ...env, ...extra } });
    child.on('error', e => { child.failure = e; });
    return child;
  };
  const status = (name, ms = 20_000) => server.waitFor(m => m.type === 'event' && m.name === name, ms, name);
  const request = (op, args = {}) => server.request(op, args, bot, op === 'session.start' ? 65_000 : 25_000);
  async function ok(op, args) {
    const reply = await request(op, args);
    assert.equal(reply.ok, true, op + ' failed: ' + reply.error?.code);
    return reply.result;
  }
  const pressLocal = async stage => {
    assert.ok(stage === 'once' || stage === 'stop');
    assert.ok(client.pid && client.exitCode === null && client.signalCode === null);
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', localUI], {
      windowsHide: true, timeout: 35_000,
      env: { ...env, TEST_RELAY_PID: String(client.pid), TEST_RELAY_STAGE: stage, TEST_RELAY_MARKER: marker },
    });
  };
  await server.start();
  client = launched(exe, ['--force-renderer-accessibility'], {
    SKLUBOT_DATA_DIR: path.join(dir, 'client'), SKLUBOT_RELAIS_SERVER: server.url, SKLUBOT_DEFAULT_SERVER: server.url,
  });
  await until(() => {
    if (client.failure) throw client.failure;
    assert.equal(client.exitCode, null, 'client exited before pairing');
    return server.pairCode;
  }, 'loopback pairing', 55_000);
  assert.equal(server.hello.device.platform, 'win32');
  assert.equal(server.hello.auth, null);
  assert.ok(server.confirmPairing(server.pairCode));
  assert.equal((await status('relay.state')).locked, false);
  const [grant] = await Promise.all([
    ok('session.start', { reason: 'One-time input on the test window' }),
    status('consent.requested').then(async e => {
      assert.equal(e.kind, 'session');
      assert.equal(e.bot.name, marker);
      await pressLocal('once');
    }),
  ]);
  assert.equal(grant.grant, 'once');
  t.diagnostic('packaged client paired locally and accepted a single grant via Windows UI Automation');

  // The existing Electron target logs actual renderer events. It has a textarea
  // covering its client area at (60,120), size 760×520, in logical screen units.
  fs.writeFileSync(log, '');
  const history = () => fs.readFileSync(log, 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l));
  target = launched(require('electron'), [path.join(root, 'test', 'target-app'), '--user-data-dir=' + path.join(dir, 'target')], { TARGET_LOG: log });
  const active = await until(async () => {
    if (target.failure) throw target.failure;
    assert.equal(target.exitCode, null, 'target exited');
    const { active: a } = await ok('window.active');
    return a?.pid === target.pid && a.title === 'Cible de test' && a.windowId && a;
  }, 'foreground test target', 35_000);
  const expect = { app: active.app, windowId: active.windowId, pid: target.pid };
  const point = { x: 300, y: 350, expect };
  const display = await ok('screen.info');
  assert.ok(display.width > point.x && display.height > point.y);
  const shot = await ok('screen.capture', { window: true, format: 'jpeg', maxWidth: 480 });
  assert.equal(shot.window, 'Cible de test');
  assert.ok(shot.width > 0 && shot.height > 0 && Buffer.from(shot.data, 'base64').readUInt16BE() === 0xffd8);
  const stale = await request('mouse.click', { ...point, expect: { ...expect, windowId: 'stale-target' } });
  assert.equal(stale.error?.code, 'window_changed');
  await ok('mouse.move', point);
  await ok('mouse.click', point);
  const click = await until(() => history().find(e => e.type === 'mousedown'), 'native click');
  assert.equal(click.button, 0);
  assert.ok(Math.abs(click.screenX - point.x) <= 2 && Math.abs(click.screenY - point.y) <= 2);
  const typed = 'atlas42';
  await ok('keyboard.type', { text: typed, expect });
  await until(() => history().some(e => e.type === 'value' && e.value === typed), 'native input result');
  t.diagnostic('target-only JPEG, stale window refusal, real mouse and text events verified');

  await pressLocal('stop');
  assert.equal((await status('session.ended')).reason, 'user_stop');
  await status('relay.locked');
  for (const [op, args] of [['mouse.click', point], ['keyboard.type', { text: 'x', expect }], ['screen.capture', { window: true }], ['session.start', {}]]) {
    assert.equal((await request(op, args)).error?.code, 'locked', op + ' after Stop');
  }
  await sleep(300);
  assert.equal(target.exitCode, null);
  assert.equal(history().filter(e => e.type === 'mousedown').length, 1);
  assert.equal(history().filter(e => e.type === 'value').at(-1).value, typed);
  t.diagnostic('local Stop locked new gestures, observation and re-entry; target unchanged');
});
