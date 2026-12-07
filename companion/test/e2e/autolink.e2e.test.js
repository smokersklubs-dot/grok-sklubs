'use strict';
/*
 * « Laisser tes bots utiliser cet ordinateur ? » end to end under Xvfb (see test/run-e2e.sh): the Sklubot window's page
 * asks the desktop bridge to link this computer, the app asks the person in its own native dialog, and only after
 * « Oui » does its relay connect and hand the one-time code back to the page. The fake server stands in for both the
 * web app (the page) and the relay endpoint; server.confirmPairing(code) stands in for the page's
 * POST /api/relay/pairings with its session.
 *
 * Checked: the automatic offer answered « Plus tard » (Escape) gives no code and opens no relay connection; an explicit
 * « Oui » (Enter) links the computer; the page never sees a token; once linked, asking again answers « already ».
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

