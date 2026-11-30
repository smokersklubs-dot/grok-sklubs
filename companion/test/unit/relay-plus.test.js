'use strict';
// Platform item 11: browsers and code editors read-only by default (per-app owner allowance), file managers refused,
// waiting while the owner types, focus and clipboard restored after a session, a screenshot of one window.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../src/main/relay-plus');
const G = require('../../src/main/guard');
const { makeCore } = require('./helpers');

const NAV = new Set(['tab', 'pagedown']);
test('read-only groups and the verdict', () => {
  assert.equal(P.readOnlyGroup({ app: 'Google Chrome' }), 'browser');
  assert.equal(P.readOnlyGroup({ app: 'Code', bundle: 'com.microsoft.VSCode' }), 'editor');
  assert.equal(P.readOnlyGroup({ app: 'gedit' }), null);
  assert.match(P.readOnlyVerdict({ app: 'Firefox' }, {}, 'mouse.click', {}, NAV), /^read_only: Firefox/);
  assert.equal(P.readOnlyVerdict({ app: 'Firefox' }, {}, 'mouse.scroll', {}, NAV), null, 'scrolling reads');
  assert.equal(P.readOnlyVerdict({ app: 'Firefox' }, {}, 'keyboard.press', { key: 'pagedown', modifiers: [] }, NAV), null);
  assert.ok(P.readOnlyVerdict({ app: 'Firefox' }, {}, 'keyboard.press', { key: 'pagedown', modifiers: ['control'] }, NAV));
  assert.equal(P.readOnlyVerdict({ app: 'Firefox' }, { writeApps: ['firefox'] }, 'keyboard.type', {}, NAV), null, 'the owner allowed it');
});

test('file managers are refused by default, in the relay and the server lists alike', () => {
  for (const a of ['Finder', 'Explorer', 'Nautilus', 'org.gnome.Nautilus', 'Dolphin', 'Thunar']) assert.equal(G.deniedGroup({ app: a }), 'files', a);
  assert.equal(G.deniedName('Files'), null, 'a generic word in a title is not a file manager');
});

test('the owner is typing: wait until quiet, give up after the limit', async () => {
  assert.equal(P.ownerActive(200, 5000), true, 'input 0.2 s ago, the bot acted 5 s ago: the owner');
  assert.equal(P.ownerActive(200, 250), false, 'that input was the bot\'s own');
  assert.equal(P.ownerActive(3000, 9000), false);
  let idle = 100; const slept = [];
  assert.equal(await P.waitQuiet(() => idle, () => 60_000, async (ms) => { slept.push(ms); idle += 2000; }), true);
  assert.equal(slept.length, 1);
  assert.equal(await P.waitQuiet(() => 10, () => 60_000, async () => {}, 1000), false);
  assert.equal(await P.waitQuiet(() => null, () => 0, async () => {}), true, 'idle time unknown: does not block');
});

test('crop: the window in front, scaled to the picture, kept inside it', () => {
  assert.deepEqual(P.cropRect({ x: 100, y: 50, width: 400, height: 300 }, { width: 1000, height: 800 }, { width: 500, height: 400 }), { x: 50, y: 25, width: 200, height: 150 });
  assert.deepEqual(P.cropRect({ x: 900, y: 700, width: 400, height: 300 }, { width: 1000, height: 800 }, { width: 1000, height: 800 }), { x: 900, y: 700, width: 100, height: 100 });
  assert.equal(P.cropRect({ x: 2000, y: 0, width: 10, height: 10 }, { width: 1000, height: 800 }, { width: 1000, height: 800 }), null);
});

test('relay: a click in the browser is refused until the owner allows that app; the banner gets the app\'s name', async () => {
  const seen = [];
  const k = makeCore({ answers: { session: 'once' }, active: { app: 'Google Chrome', bundle: 'com.google.Chrome', pid: 7, windowId: '0x7', title: 'Mail' }, extraCaps: { idleMs: async () => 60_000 } });
  k.core.d.ui.onApp = (name) => seen.push(name);
  await k.req('session.start', { reason: 'test' });
  assert.equal((await k.req('mouse.click', { x: 1, y: 1 })).error.code, 'blocked_app');
  assert.ok((await k.req('mouse.scroll', { dx: 0, dy: 3 })).ok, 'reading is fine');
  await k.req('guard.set', { writeApps: ['Google Chrome'] });
  assert.ok((await k.req('mouse.click', { x: 1, y: 1 })).ok);
  assert.ok(seen.includes('Google Chrome'));
});

test('relay: focus and clipboard are put back at the end of the session', async () => {
  let clip = 'à moi';
  const focused = [];
  const k = makeCore({ answers: { session: 'once' }, extraCaps: { idleMs: async () => 60_000, clipboardRead: async () => ({ text: clip }), clipboardWrite: async (a) => { clip = a.text; return {}; }, focusWindow: async (a) => { focused.push(a); return {}; } } });
  await k.req('session.start', { reason: 'test' });
  k.core.noteClipboardWrite('du bot'); clip = 'du bot';
  await k.req('session.end', {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(clip, 'à moi');
  assert.deepEqual(focused.at(-1), { id: '0x1' });
});

test('relay: a picture of the window in front only; never of a refused app', async () => {
  const k = makeCore({ answers: { session: 'once' }, extraCaps: { captureWindow: async (a) => ({ format: 'jpeg', width: 4, height: 3, data: Buffer.from('w'), window: a.title }) } });
  await k.req('session.start', { reason: 'test' });
  const r = await k.req('screen.capture', { window: true });
  assert.equal(r.result.window, 'notes.txt - gedit');
  k.fg.current = { app: 'KeePassXC', pid: 9, windowId: '0x9', title: 'Coffre' };
  assert.equal((await k.req('screen.capture', { window: true })).error.code, 'blocked_app');
});

test('files: a picture or a PDF is read whole with media: true, capped; text reading is unchanged', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { createFileCaps } = require('../../src/main/capabilities/files');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-media-')), dir = path.join(home, 'Docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]));
  fs.writeFileSync(path.join(dir, 'big.pdf'), Buffer.alloc(3 * 1024 * 1024 + 1));
  const caps = createFileCaps({ getFolders: () => [{ id: 'f1', name: 'Docs', path: dir, write: false }], trash: async () => {}, home, platform: 'linux' });
  const r = await caps.fsRead({ root: 'Docs', path: 'a.png', maxBytes: 1000, media: true });
  assert.equal(r.media.mime, 'image/png');
  assert.equal(Buffer.from(r.media.data, 'base64').length, 5);
  await assert.rejects(caps.fsRead({ root: 'Docs', path: 'big.pdf', maxBytes: 1000, media: true }), /too large/);
  await assert.rejects(caps.fsRead({ root: 'Docs', path: 'a.png', maxBytes: 1000 }), /not a text file/);
  fs.rmSync(home, { recursive: true, force: true });
});
