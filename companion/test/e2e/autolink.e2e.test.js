'use strict';
/*
 * « Laisser tes bots utiliser cet ordinateur ? » end to end under Xvfb (see test/run-e2e.sh): the Sklubot window's page
 * asks the desktop bridge to link this computer, the app asks the person in its own native dialog, and only after
 * « Oui » does its relay connect and hand the one-time code back to the page. The fake server stands in for both the
 * web app (the page) and the relay endpoint; server.confirmPairing(code) stands in for the page's
 * POST /api/relay/pairings with its session.
 *
 * Checked: the automatic offer answered « Plus tard » (Escape) gives no code and opens no relay connection; a
 * sklubot://relier link (a second launch, as Windows and Linux hand it over; the same path as the menu and tray item
 * « Relier cet ordinateur… ») asks again after that « Plus tard », its query string is ignored and logged, and any
 * other sklubot:// link does nothing; an explicit « Oui » (Enter) links the computer; the page never sees a token;
 * once linked, asking again answers « already ».
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { FakeServer } = require('../fake-server');
const h = require('./helpers');

const MODE = process.env.RELAIS_MODE || 'dev';
const packaged = MODE === 'packaged';

const until = async (fn, ms = 20000, what = 'condition') => {
  const t = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timeout: ${what}`); await h.sleep(150); }
};
const key = (k) => execFileSync('xdotool', ['key', k]);

test(`one-click link (${MODE}): native consent, then the code goes to the signed-in page`, { timeout: 180_000 }, async (t) => {
  const server = new FakeServer();
  await server.start();
  const reports = {};
  /** Commands for the page, which polls GET /cmd: { fn: 'ask'|'state', k, opts }. */
  const cmds = [];
  // The same origin serves the page (the web app) and the relay endpoint, as the real server does.
  server.http.removeAllListeners('request');
  server.http.on('request', (req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/report') {
        try { const { k, v } = JSON.parse(body); reports[k] = v; } catch { /* ignore */ }
        res.writeHead(204).end();
        return;
      }
      if (req.url === '/cmd') {
        const c = cmds.shift();
        if (!c) { res.writeHead(204).end(); return; }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(c));
        return;
      }
      if (req.url === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>Sklubot test</title><body style="background:#202020;color:#fff;font:16px sans-serif"><h1>Sklubot</h1>
<script>
const report = (k, v) => fetch('/report', { method: 'POST', body: JSON.stringify({ k, v }) });
const ask = async (k, opts) => { try { report(k, await window.sklubotDesktop.relay.link(opts)); } catch (e) { report(k, 'error ' + e); } };
const state = async (k) => report(k, await window.sklubotDesktop.relay.status());
state('before');
// As the web app does (web/src/lib/desktopRelay.ts): a request from the app's menu / a sklubot://relier link is taken
// once, then asked through link() like the page's own button.
let requests = 0;
window.sklubotDesktop.relay.onLinkRequest(async () => {
  const yes = await window.sklubotDesktop.relay.takeLinkRequest();
  report('request' + (++requests), yes);
  if (yes) ask('deep' + requests, {});
});
setInterval(async () => {
  const r = await fetch('/cmd');
  if (r.status !== 200) return;
  const c = await r.json();
  if (c.fn === 'ask') ask(c.k, c.opts); else state(c.k);
}, 200);
</script></body>`);
    });
  });
  const dataDir = h.tmpDir('sklubot-autolink-');
  fs.writeFileSync(path.join(dataDir, 'sklubot.json'), JSON.stringify({ version: 1, server: server.url }), { mode: 0o600 });
  const app = h.launchRelay({ packaged, dataDir });
  t.after(async () => { await h.stop(app); await server.close(); });
  // The page itself calls the bridge (it is the only caller the app accepts); the test only tells it what to call.
  const ask = (k, opts) => cmds.push({ fn: 'ask', k, opts });
  const state = (k) => cmds.push({ fn: 'state', k });

  await t.test('the page sees an unlinked computer', async () => {
    await until(() => reports.before, 30000, `page ready\n${app.output}`);
    assert.equal(reports.before.linked, false);
    assert.ok(!reports.before.deviceId);
  });

  await t.test('automatic offer, « Plus tard »: no code, no relay connection', async () => {
    ask('auto', { auto: true });
    await h.sleep(1500);
    h.screenshot(`autolink-${MODE}-01-question.png`);
    key('Escape');
    await until(() => reports.auto, 10000, 'answer to the automatic offer');
    assert.deepEqual(reports.auto, { ok: false, reason: 'later' });
    assert.equal(server.ws, null, 'the relay did not connect');
    ask('again', { auto: true });
    await until(() => reports.again, 10000, 'second automatic offer');
    assert.deepEqual(reports.again, { ok: false, reason: 'later' }, 'not asked twice');
  });

  await t.test('sklubot://relier asks again after « Plus tard »; its parameters are ignored; other links do nothing', async () => {
    const logFile = path.join(dataDir, 'logs', 'actions.log');
    const readLog = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '');
    // An unknown action, then the real one with a code and an account a web page made up.
    const other = h.launchRelay({ packaged, dataDir, args: ['sklubot://pair/ABCD-EFGH'] });
    await until(() => /deeplink\.ignored/.test(readLog()), 15000, 'unknown link logged');
    await h.stop(other);
    assert.equal(reports.request1, undefined, 'an unknown link asks nothing');
    await h.sleep(5200); // the app ignores a new question for 5 s after « Plus tard »
    const evil = h.launchRelay({ packaged, dataDir, args: ['sklubot://relier?code=ZZZZ-ZZZZ&account=attacker&server=https://evil.example'] });
    await until(() => reports.request1 !== undefined, 15000, `link request reached the page\n${app.output}`);
    await h.stop(evil);
    assert.equal(reports.request1, true);
    await h.sleep(1500);
    h.screenshot(`autolink-${MODE}-01b-question-from-link.png`);
    key('Escape');
    await until(() => reports.deep1, 10000, 'answer to the question from the link');
    assert.deepEqual(reports.deep1, { ok: false, reason: 'later' });
    assert.equal(server.ws, null, 'the relay did not connect');
    const log = readLog();
    assert.match(log, /deeplink\.params_ignored/);
    assert.doesNotMatch(log, /ZZZZ-ZZZZ.*autolink|attacker.*autolink/, 'nothing of the query string was used');
    assert.ok(!log.includes('evil.example') || /deeplink\.params_ignored[^\n]*evil\.example/.test(log), 'the server in the link is only logged as ignored');
  });

  await t.test('menu Sklubot › « Relier cet ordinateur… » asks again', async () => {
    await h.sleep(5200);
    execFileSync('xdotool', ['mousemove', '30', '33', 'click', '1']);
    await h.sleep(800);
    h.screenshot(`autolink-${MODE}-01c-menu.png`);
    // Recharger, Changer de serveur…, Ouvrir dans le navigateur, then « Relier cet ordinateur… » (the separator is skipped).
    for (let i = 0; i < 4; i++) { key('Down'); await h.sleep(120); }
    h.screenshot(`autolink-${MODE}-01d-menu-item.png`);
    key('Return');
    await until(() => reports.request2 !== undefined, 15000, 'menu request reached the page');
    assert.equal(reports.request2, true);
    await h.sleep(1500);
    key('Escape');
    await until(() => reports.deep2, 10000, 'answer to the question from the menu');
    assert.deepEqual(reports.deep2, { ok: false, reason: 'later' });
  });

  await t.test('« Oui, relier cet ordinateur »: the code reaches the page, the page confirms it, linked', async () => {
    await h.sleep(5200); // the app ignores a new question for 5 s after « Plus tard »
    ask('yes', {});
    await h.sleep(1500);
    h.screenshot(`autolink-${MODE}-02-question-explicit.png`);
    key('Return');
    await until(() => reports.yes, 30000, `answer « Oui »\n${app.output}`);
    assert.equal(reports.yes.ok, true, JSON.stringify(reports.yes));
    assert.equal(reports.yes.code, server.pairCode);
    assert.deepEqual(Object.keys(reports.yes).sort(), ['code', 'ok']);
    assert.ok(server.confirmPairing(reports.yes.code));
    await until(() => server.authed, 10000, 'relay welcomed');
    await until(async () => { delete reports.after; state('after'); await until(() => reports.after, 5000); return reports.after.linked; }, 15000, 'linked');
    assert.ok(!JSON.stringify(reports).includes(server.tokens.get(server.deviceId)), 'no token reached the page');
    assert.equal(reports.after.deviceId, server.deviceId);
    ask('linked', {});
    await until(() => reports.linked, 10000, 'ask once linked');
    assert.deepEqual(reports.linked, { ok: false, reason: 'already' });
    h.screenshot(`autolink-${MODE}-03-linked.png`);
  });
});

