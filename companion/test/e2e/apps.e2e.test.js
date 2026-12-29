'use strict';
/*
 * ART-08 end to end under Xvfb (test/run-e2e.sh): a creation installed as an application.
 * A local web server stands in for the user's Ollobu server. HOME points to a temporary folder, so the Linux
 * .desktop entry is written there and nowhere else.
 *
 * Checked: `sklubot://app/<token>` at launch opens ONLY that application's window (the main window stays closed), on
 * the server's `/?app=<token>` page, with a bridge that only says « application window » (no badge, relay, install or
 * Node); a second link is handed to the running app and opens a second window; from the main window, install() asks a
 * native question, writes the .desktop entry (Exec = this app + the link) and lists the app; uninstall() defaults to
 * « Annuler » (Enter keeps the app installed).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const h = require('./helpers');
const { execFileSync } = require('node:child_process');
const key = (k) => execFileSync('xdotool', ['key', k]);
/** Waits for the app's native question (a visible window titled « Ollobu »), brings it to the front, then presses a key. */
async function answer(k) {
  const found = await until(() => {
    try { return execFileSync('xdotool', ['search', '--onlyvisible', '--name', '^Ollobu$']).toString().trim().split('\n').filter(Boolean).pop(); } catch { return null; }
  }, 20000, 'the native question');
  try { execFileSync('xdotool', ['windowactivate', '--sync', found]); } catch { /* no window manager: it already has the focus */ }
  await h.sleep(300);
  key(k);
}

const MODE = process.env.RELAIS_MODE || 'dev';
const packaged = MODE === 'packaged';
const TOKEN = 'hstTf7aC0B_XBMDFcRaGrKt6';
const TOKEN2 = 'Zq9_secondApp-000000001';

const until = async (fn, ms = 20000, what = 'condition') => {
  const t = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timeout: ${what}`); await h.sleep(150); }
};

async function server() {
  const s = { requests: [], reports: {}, origin: '', action: '', server: /** @type {http.Server | null} */ (null) };
  s.server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      s.requests.push(req.url);
      if (req.method === 'POST' && req.url === '/report') {
        try { const { k, v } = JSON.parse(body); s.reports[k] = v; } catch { /* ignore */ }
        res.writeHead(204).end();
        return;
      }
      if (req.url === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>Ollobu application test main</title><body style="background:#202020"><script>
const report = (k, v) => fetch('/report', { method: 'POST', body: JSON.stringify({ k, v }) });
const app = new URLSearchParams(location.search).get('app');
const d = window.sklubotDesktop;
if (app) {
  document.title = 'App ' + app.slice(0, 6);
  report('app:' + app, { keys: d ? Object.keys(d).sort() : null, appWindow: !!(d && d.appWindow), node: typeof require + '/' + typeof process });
} else {
  report('main', { apps: !!(d && d.apps) });
  (async () => { try {
    if (${JSON.stringify(s.action)} === 'install') { report('install', await d.apps.install(${JSON.stringify(TOKEN)}, 'Devis packaging')); report('list', await d.apps.list()); }
    if (${JSON.stringify(s.action)} === 'install-conflict') { report('conflict', await d.apps.install(${JSON.stringify(TOKEN2)}, 'Devis packaging')); report('conflictList', await d.apps.list()); }
    if (${JSON.stringify(s.action)} === 'uninstall') { report('uninstall', await d.apps.uninstall(${JSON.stringify(TOKEN)})); report('list2', await d.apps.list()); }
  } catch (e) { report('error', String(e && e.message || e)); } })();
}
</script></body>`);
    });
  });
  await new Promise((r) => s.server.listen(0, '127.0.0.1', r));
  s.origin = `http://127.0.0.1:${/** @type {any} */ (s.server.address()).port}`;
  return s;
}

test(`installed applications (${MODE}): sklubot://app/<token> windows, install and uninstall`, { timeout: 240_000 }, async (t) => {
  const mine = await server();
  const dataDir = h.tmpDir('sklubot-apps-');
  const home = path.join(dataDir, 'home');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'sklubot.json'), JSON.stringify({ version: 1, server: mine.origin }), { mode: 0o600 });
  const env = { HOME: home, XDG_DATA_HOME: path.join(home, '.local', 'share') };
  let app = h.launchRelay({ packaged, dataDir, env, args: [`sklubot://app/${TOKEN}`] });
  t.after(async () => { await h.stop(app); mine.server && mine.server.close(); });

  await t.test('a launch link opens only that application, on its app page, with a minimal bridge', async () => {
    const r = await until(() => mine.reports[`app:${TOKEN}`], 30000, `app window\n${app.output}`);
    assert.deepEqual(r, { keys: ['appWindow', 'isDesktop', 'platform'], appWindow: true, node: 'undefined/undefined' });
    await h.sleep(2500);
    assert.ok(!mine.requests.includes('/'), `the main window did not open: ${mine.requests.join(' ')}`);
    h.screenshot(`apps-${MODE}-01-app-window.png`);
  });

  await t.test('a second link goes to the running app and opens a second application window', async () => {
    const second = h.launchRelay({ packaged, dataDir, env, args: [`sklubot://app/${TOKEN2}`] });
    await until(() => mine.reports[`app:${TOKEN2}`], 30000, 'second app window');
    await until(() => second.exitCode !== null, 15000, 'the second launch hands over and exits');
    // An unknown or malformed link opens nothing new.
    const bad = h.launchRelay({ packaged, dataDir, env, args: ['sklubot://app/../../etc'] });
    await until(() => bad.exitCode !== null, 15000, 'bad link exits');
    await h.sleep(1500);
    assert.ok(!Object.keys(mine.reports).some((k) => k.includes('etc')));
  });

  await t.test('install from the main window: native question, .desktop entry, listed; uninstall defaults to Cancel', async () => {
    await h.stop(app);
    mine.action = 'install';
    // Do not mistake the report from the earlier deep-link launch for the new window after installation.
    delete mine.reports[`app:${TOKEN}`];
    app = h.launchRelay({ packaged, dataDir, env });
    await until(() => mine.reports.main, 30000, `main window\n${app.output}`);
    assert.deepEqual(mine.reports.main, { apps: true });
    // The native question is up: the person presses Enter on « Installer » (the default button).
    await h.sleep(800);
    h.screenshot(`apps-${MODE}-02-install-question.png`);
    assert.equal(mine.reports.install, undefined, 'installation waits for the native answer');
    await answer('Return');
    const done = await until(() => mine.reports.install || (mine.reports.error && { error: mine.reports.error }), 20000, `install answered\n${app.output}`);
    assert.deepEqual(done, { ok: true, shortcut: true });
    assert.deepEqual((await until(() => mine.reports.list, 10000, 'list')).map((a) => [a.id, a.title, a.shortcut]), [[TOKEN, 'Devis packaging', true]]);
    const entry = path.join(home, '.local', 'share', 'applications', `sklubot-app-${TOKEN}.desktop`);
    const text = fs.readFileSync(entry, 'utf8');
    assert.match(text, /^Name=Devis packaging$/m);
    assert.match(text, new RegExp(`^Exec=".+" sklubot://app/${TOKEN}$`, 'm'));
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'sklubot.json'), 'utf8'));
    assert.equal(saved.apps.length, 1);
    assert.equal(saved.apps[0].shortcut, entry);
    // Installing opens the application at once.
    await until(() => mine.reports[`app:${TOKEN}`], 20000, 'opened after install');

    await h.stop(app);
    mine.action = 'uninstall';
    mine.reports.main = undefined;
    app = h.launchRelay({ packaged, dataDir, env });
    await until(() => mine.reports.main, 30000, 'main window again');
    await h.sleep(800);
    h.screenshot(`apps-${MODE}-03-uninstall-question.png`);
    assert.equal(mine.reports.uninstall, undefined, 'uninstall waits for the native answer');
    await answer('Return'); // the default is « Annuler »
    assert.deepEqual(await until(() => mine.reports.uninstall, 20000, 'uninstall answered'), { ok: false, reason: 'declined' });
    assert.ok(fs.existsSync(entry), 'Enter kept the application installed');
    assert.equal((await until(() => mine.reports.list2, 10000, 'list2')).length, 1);
  });

  await t.test('a native install never overwrites an unrelated existing Linux shortcut', async () => {
    await h.stop(app);
    const foreign = path.join(home, '.local', 'share', 'applications', `sklubot-app-${TOKEN2}.desktop`);
    fs.writeFileSync(foreign, 'foreign file: leave untouched');
    mine.action = 'install-conflict';
    mine.reports.main = undefined;
    app = h.launchRelay({ packaged, dataDir, env });
    await until(() => mine.reports.main, 30000, 'main window');
    await h.sleep(800);
    await answer('Return');
    assert.deepEqual(await until(() => mine.reports.conflict, 20000, 'collision refused'), { ok: false, reason: 'shortcut' });
    assert.equal(fs.readFileSync(foreign, 'utf8'), 'foreign file: leave untouched');
    assert.deepEqual((await until(() => mine.reports.conflictList, 10000, 'conflict list')).map((a) => a.id), [TOKEN]);
  });
});
