'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createAutoLink, linkStatus, waitForCode, LATER_MS, CONSENT_MS } = require('../../src/main/auto-link');

const ORIGIN = 'https://sklubot.sklubs.fr';

/** A relay and a person at the computer, both scripted. */
function setup(o = {}) {
  const r = {
    server: o.server ?? null,
    auth: o.auth ?? false,
    deviceId: o.deviceId ?? null,
    status: o.status ?? 'idle',
    code: null,
    paired: [],
    answers: [...(o.answers ?? [])],
    asked: [],
    laterAt: o.laterAt ?? 0,
    t: o.t ?? 1_000_000_000,
    controlled: o.controlled ?? false,
    codeResult: o.codeResult ?? { code: 'ABCD-EFGH' },
  };
  const link = createAutoLink({
    appOrigin: () => (o.appOrigin === undefined ? ORIGIN : o.appOrigin),
    relay: {
      server: () => r.server,
      hasAuth: () => r.auth,
      deviceId: () => r.deviceId,
      status: () => r.status,
      pendingCode: () => r.code,
      pairWith: (origin) => { r.paired.push(origin); r.server = origin; r.auth = false; r.status = 'pairing'; },
      waitForCode: async () => { if ('code' in r.codeResult) r.code = r.codeResult.code; return r.codeResult; },
    },
    confirm: async (q) => { r.asked.push(q); return r.answers.shift() === true; },
    controlled: () => r.controlled,
    prefs: { laterAt: () => r.laterAt, setLaterAt: (t) => { r.laterAt = t; } },
    version: '1.2.0',
    log: () => undefined,
    now: () => r.t,
  });
  return { r, link };
}

test('consent first: without « Oui » on the computer nothing is paired and no code is handed out', async () => {
  const { r, link } = setup({ answers: [false] });
  assert.deepEqual(await link.link(), { ok: false, reason: 'later' });
  assert.equal(r.asked.length, 1, 'the person was asked');
  assert.deepEqual(r.paired, [], 'no pairing started');
  assert.equal(r.code, null);
});

test('« Oui »: the relay pairs with the server shown in the window and the page gets the one-time code only', async () => {
  const { r, link } = setup({ answers: [true] });
  const res = await link.link();
  assert.deepEqual(res, { ok: true, code: 'ABCD-EFGH' });
  assert.deepEqual(r.paired, [ORIGIN]);
  assert.equal(r.asked[0].host, 'sklubot.sklubs.fr');
  assert.equal(Object.keys(res).includes('token'), false);
});

test('the automatic offer: « Plus tard » is remembered for a week and is the dialog default; the button still asks', async () => {
  const { r, link } = setup({ answers: [false, false] });
  assert.deepEqual(await link.link({ auto: true }), { ok: false, reason: 'later' });
  assert.equal(r.asked[0].auto, true);
  r.t += 60_000;
  assert.deepEqual(await link.link({ auto: true }), { ok: false, reason: 'later' });
  assert.equal(r.asked.length, 1, 'not asked again automatically');
  // A new run of the app, a day later: still quiet.
  const again = setup({ laterAt: r.laterAt, t: r.t + 24 * 3600_000 });
  assert.deepEqual(await again.link.link({ auto: true }), { ok: false, reason: 'later' });
  assert.equal(again.r.asked.length, 0);
  // A week later the offer comes back.
  const week = setup({ laterAt: r.laterAt, t: r.laterAt + LATER_MS + 1, answers: [true] });
  assert.equal((await week.link.link({ auto: true })).ok, true);
  // The explicit button asks even inside the week (after the short anti-spam pause).
  r.t += 10_000;
  await link.link();
  assert.equal(r.asked.length, 2);
});

test('the automatic offer is shown at most once per run even after « Oui » failed', async () => {
  const { r, link } = setup({ answers: [true], codeResult: { error: 'unreachable' } });
  assert.deepEqual(await link.link({ auto: true }), { ok: false, reason: 'unreachable' });
  assert.deepEqual(await link.link({ auto: true }), { ok: false, reason: 'later' });
  assert.equal(r.asked.length, 1);
});

test('already linked to this server: no dialog; outdated relay reported by the status', async () => {
  const { r, link } = setup({ server: ORIGIN, auth: true, deviceId: 'dev_1', status: 'online' });
  assert.deepEqual(await link.link(), { ok: false, reason: 'already' });
  assert.equal(r.asked.length, 0);
  assert.deepEqual(link.status(), { linked: true, sameServer: true, elsewhere: false, deviceId: 'dev_1', status: 'online', version: '1.2.0' });
});

test('linked to another account of this server (the page does not see the device): relink asks, warns, and pairs', async () => {
  const { r, link } = setup({ server: ORIGIN, auth: true, deviceId: 'dev_x', status: 'online', answers: [true] });
  assert.deepEqual(await link.link({ auto: true, relink: true }), { ok: false, reason: 'already' }, 'never automatic');
  assert.equal((await link.link({ relink: true })).ok, true);
  assert.equal(r.asked[0].relink, true);
  assert.deepEqual(r.paired, [ORIGIN]);
});

test('linked elsewhere (another server): the status says so without the other device id; relinking warns in the dialog', async () => {
  const { r, link } = setup({ server: 'https://autre.exemple', auth: true, deviceId: 'dev_other', status: 'online', answers: [true] });
  const st = link.status();
  assert.equal(st.linked, false);
  assert.equal(st.elsewhere, true);
  assert.equal(st.deviceId, null);
  assert.equal(st.status, 'idle', 'the other server’s state is not shown');
  assert.equal((await link.link()).ok, true);
  assert.equal(r.asked[0].relink, true);
});

test('a revoked device on this server is not « linked »; linking again asks and warns', async () => {
  const { r, link } = setup({ server: ORIGIN, auth: true, deviceId: 'dev_1', status: 'unauthorized', answers: [true] });
  assert.equal(link.status().linked, false);
  assert.equal((await link.link()).ok, true);
  assert.equal(r.asked[0].relink, true);
});

test('while a bot holds this computer, no dialog is shown (it could click « Oui » itself)', async () => {
  const { r, link } = setup({ controlled: true, answers: [true] });
  assert.deepEqual(await link.link(), { ok: false, reason: 'busy' });
  assert.equal(r.asked.length, 0);
});

test('one dialog at a time, and a short pause after « Plus tard »', async () => {
  const { r, link } = setup();
  let release;
  const slow = createAutoLink({
    appOrigin: () => ORIGIN,
    relay: { server: () => null, hasAuth: () => false, deviceId: () => null, status: () => 'idle', pendingCode: () => null, pairWith: () => undefined, waitForCode: async () => ({ code: 'ABCD-EFGH' }) },
    confirm: () => new Promise((res) => { release = res; }),
    controlled: () => false,
    prefs: { laterAt: () => 0, setLaterAt: () => undefined },
    version: '1', log: () => undefined,
  });
  const first = slow.link();
  assert.deepEqual(await slow.link(), { ok: false, reason: 'busy' });
  release(false);
  assert.deepEqual(await first, { ok: false, reason: 'later' });
  assert.deepEqual(await slow.link(), { ok: false, reason: 'busy' }, 'anti-spam pause');
  void r; void link;
});

test('a retry of the same pairing (the page’s confirmation failed) reuses the « Oui » while the code lives, not after', async () => {
  const { r, link } = setup({ answers: [true, false] });
  assert.equal((await link.link()).ok, true);
  r.t += 60_000;
  assert.deepEqual(await link.link(), { ok: true, code: 'ABCD-EFGH' });
  assert.equal(r.asked.length, 1);
  r.t += CONSENT_MS;
  assert.deepEqual(await link.link(), { ok: false, reason: 'later' });
  assert.equal(r.asked.length, 2, 'asked again once the code would have expired');
});

test('no server in the window, outdated relay, bad code: clear reasons', async () => {
  assert.deepEqual(await setup({ appOrigin: null }).link.link(), { ok: false, reason: 'no_server' });
  assert.deepEqual(await setup({ answers: [true], codeResult: { error: 'outdated' } }).link.link(), { ok: false, reason: 'outdated' });
  assert.deepEqual(await setup({ answers: [true], codeResult: { code: 'not a code!' } }).link.link(), { ok: false, reason: 'unreachable' });
});

test('linkStatus compares origins exactly', () => {
  const base = { hasAuth: true, deviceId: 'd', status: 'online', version: '1' };
  assert.equal(linkStatus({ ...base, appOrigin: ORIGIN, relayServer: `${ORIGIN}/` }).linked, true);
  assert.equal(linkStatus({ ...base, appOrigin: ORIGIN, relayServer: 'https://sklubot.sklubs.fr.evil.com' }).linked, false);
  assert.equal(linkStatus({ ...base, appOrigin: ORIGIN, relayServer: 'http://sklubot.sklubs.fr' }).linked, false);
  assert.equal(linkStatus({ ...base, appOrigin: null, relayServer: ORIGIN }).linked, false);
});

test('waitForCode: the next code, the outdated close, or a timeout', async () => {
  const conn = Object.assign(new EventEmitter(), { status: 'connecting', pairing: null });
  const p = waitForCode(() => conn, 1000);
  conn.emit('pairing', { code: 'WXYZ-2345' });
  assert.deepEqual(await p, { code: 'WXYZ-2345' });
  assert.equal(conn.listenerCount('pairing'), 0, 'listeners removed');
  const q = waitForCode(() => conn, 1000);
  conn.emit('status', 'outdated');
  assert.deepEqual(await q, { error: 'outdated' });
  assert.deepEqual(await waitForCode(() => conn, 10), { error: 'unreachable' });
  assert.deepEqual(await waitForCode(() => null, 10), { error: 'unreachable' });
  const ready = Object.assign(new EventEmitter(), { status: 'pairing', pairing: { code: 'AAAA-BBBB' } });
  assert.deepEqual(await waitForCode(() => ready, 10), { code: 'AAAA-BBBB' });
});

test('the web bridge: only status, link and openPanel; link sends no more than { auto }; IPC answers only the window of the server', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '../../src', f), 'utf8');
  const preload = src('preload/web-preload.js');
  assert.match(preload, /link: \(.*\) => ipcRenderer\.invoke\('desktop:relay-link', \{ auto: !!\(o && o\.auto === true\), relink: !!\(o && o\.relink === true\) \}\)/);
  assert.doesNotMatch(preload.slice(preload.indexOf('contextBridge.exposeInMainWorld')), /token/i);
  const shell = src('main/app-window.js');
  for (const ch of ['desktop:relay-status', 'desktop:relay-link', 'desktop:relay-open']) {
    const line = shell.split('\n').find((l) => l.includes(`'${ch}'`));
    assert.ok(line && /fromWeb\(ev\)/.test(line + shell.split('\n')[shell.split('\n').indexOf(line) + 1]), `${ch} checks the sender`);
  }
  // The consent is a native dialog of the app, whose default on the automatic offer is « Plus tard ».
  const main = src('main/main.js');
  assert.match(main, /dialog\.showMessageBox\(parent, opts\)/);
  assert.match(main, /defaultId: o\.auto \? 1 : 0/);
});

test('link requests remain serialized until the pairing code arrives', async () => {
  let release;
  let prompted = 0;
  let paired = 0;
  const link = createAutoLink({
    appOrigin: () => ORIGIN,
    relay: { server: () => ORIGIN, hasAuth: () => false, deviceId: () => null, status: () => 'connecting', pendingCode: () => null, pairWith: () => { paired++; }, waitForCode: () => new Promise((resolve) => { release = resolve; }) },
    confirm: async () => { prompted++; return true; }, controlled: () => false,
    prefs: { laterAt: () => 0, setLaterAt: () => undefined }, version: '1', log: () => undefined,
  });
  const first = link.link();
  await Promise.resolve();
  const second = link.link();
  await Promise.resolve();
  assert.equal(prompted, 1, 'a concurrent request cannot open another native consent dialog');
  assert.equal(paired, 1);
  assert.deepEqual(await second, { ok: false, reason: 'busy' });
  release({ code: 'ABCD-EFGH' });
  assert.deepEqual(await first, { ok: true, code: 'ABCD-EFGH' });
});

test('a changed server or active control during consent cannot start pairing', async () => {
  for (const change of ['origin', 'controlled']) {
    let current = ORIGIN;
    let controlled = false;
    let paired = 0;
    const link = createAutoLink({
      appOrigin: () => current,
      relay: { server: () => null, hasAuth: () => false, deviceId: () => null, status: () => 'idle', pendingCode: () => null, pairWith: () => { paired++; }, waitForCode: async () => ({ code: 'ABCD-EFGH' }) },
      confirm: async () => { if (change === 'origin') current = 'https://other.example'; else controlled = true; return true; }, controlled: () => controlled,
      prefs: { laterAt: () => 0, setLaterAt: () => undefined }, version: '1', log: () => undefined,
    });
    assert.deepEqual(await link.link(), { ok: false, reason: change === 'origin' ? 'no_server' : 'busy' });
    assert.equal(paired, 0);
  }
});

test('pairing code is not returned if the server changes while waiting for it', async () => {
  let current = ORIGIN;
  const link = createAutoLink({
    appOrigin: () => current,
    relay: { server: () => ORIGIN, hasAuth: () => false, deviceId: () => null, status: () => 'pairing', pendingCode: () => null, pairWith: () => undefined, waitForCode: async () => { current = 'https://other.example'; return { code: 'ABCD-EFGH' }; } },
    confirm: async () => true, controlled: () => false,
    prefs: { laterAt: () => 0, setLaterAt: () => undefined }, version: '1', log: () => undefined,
  });
  assert.deepEqual(await link.link(), { ok: false, reason: 'no_server' });
});
