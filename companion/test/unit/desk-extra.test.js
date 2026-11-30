'use strict';
/* Sweep of agent-desktop (protocol 1.10): S1 (typed text never in osascript's arguments), the control read again after
   an action (took), retrySafe on every error, windows by id, move / resize, closing an app (asked), the clipboard (asked
   every time), clicks on a secondary screen. The OS scripts only run on a real Mac / PC: here the arguments and rules. */
const test = require('node:test');
const assert = require('node:assert/strict');
const AX = require('../../src/main/capabilities/accessibility');
const { createWindowExtraCaps, nativeId } = require('../../src/main/capabilities/windows-extra');
const { validateArgs, OPS, PROTOCOL_REVISION } = require('../../src/main/protocol');
const { retrySafe } = require('../../src/main/desk-extra');
const { makeCore } = require('./helpers');

const MAC_RAW = { app: 'Mail', bundle: 'com.apple.mail', pid: 501, windows: [{ r: 'AXWindow', n: 'Nouveau message', c: [
  { r: 'AXTextField', n: 'À', v: 'lea@example.com' }, { r: 'AXCheckBox', n: 'Copie', v: '0' }, { r: 'AXButton', n: 'Envoyer' },
] }] };

test('S1: on macOS the options and the typed text go on standard input, never in the process arguments', async () => {
  const runs = [];
  const caps = AX.createAccessibilityCaps({ platform: 'darwin', trusted: () => true, run: async (file, args, input) => { runs.push({ file, args, input }); return runs.length === 1 ? JSON.stringify(MAC_RAW) : '{"done":true}'; } });
  const snap = caps.keep(await caps.readRaw({ app: 'Mail' }), true);
  const el = snap.elements.find((e) => e.name === 'À');
  await caps.act({ snap, el, action: 'set_value', text: 'Zs1-typed-secret-words' });
  assert.equal(runs.length, 2);
  for (const r of runs) {
    assert.equal(r.file, 'osascript');
    assert.deepEqual(r.args.slice(0, 3), ['-l', 'JavaScript', '-e']);
    assert.equal(r.args.length, 4, 'only the script: no options argument');
    assert.doesNotMatch(r.args.join(' '), /Zs1-typed-secret-words|"app"|"pid"/);
  }
  assert.match(runs[0].input, /"app":"Mail"/);
  assert.match(runs[1].input, /Zs1-typed-secret-words/, 'the text reaches the script on standard input');
  assert.match(AX.MAC_ACT, /readIn\(\)/);
  assert.doesNotMatch(AX.MAC_ACT, /argv\[0\]/);
  assert.doesNotMatch(AX.MAC_TREE, /argv\[0\]/);
  // Windows, as before: standard input too.
  const win = [];
  const w = AX.createAccessibilityCaps({ platform: 'win32', run: async (file, args, input) => { win.push({ file, args, input }); return '{"done":true}'; } });
  const wsnap = w.keep({ app: 'notepad', pid: 7, windows: [{ r: 'ControlType.Window', n: 'x', c: [{ r: 'ControlType.Edit', n: 'Text', pt: ['Value'] }] }] }, true);
  await w.act({ snap: wsnap, el: wsnap.elements[0], action: 'set_value', text: 'Zs1-win' });
  assert.doesNotMatch(win[0].args.join(' '), /Zs1-win/);
  assert.match(win[0].input, /Zs1-win/);
});

test('tookOf: whether an action took, from the control read again', () => {
  const field = { ref: '@s1:e1', role: 'textfield', name: 'À', enabled: true, depth: 1, path: '0.0', value: 'old' };
  assert.deepEqual(AX.tookOf('set_value', 'Léa  Martin', field, { v: 'Léa Martin', f: true }), { took: true, now: { value: 'Léa Martin', focused: true } });
  assert.equal(AX.tookOf('set_value', 'Léa', field, { v: 'Lé' }).took, false);
  assert.equal(AX.tookOf('set_value', 'Léa', field, {}).took, null, 'not readable: unknown');
  const box = { ...field, role: 'checkbox', value: '0' };
  assert.equal(AX.tookOf('toggle', '', box, { v: '1' }).took, true);
  assert.equal(AX.tookOf('toggle', '', box, { v: '0' }).took, false);
  assert.equal(AX.tookOf('toggle', '', { ...box, value: undefined }, { t: 'On' }).took, null);
  assert.equal(AX.tookOf('focus', '', field, { f: true }).took, true);
  assert.equal(AX.tookOf('select', '', field, { sel: false }).took, false);
  assert.equal(AX.tookOf('expand', '', field, { ex: true }).took, true);
  assert.deepEqual(AX.tookOf('press', '', field, { gone: true }), { took: null, gone: true, now: {} });
  assert.equal(AX.tookOf('press', '', field, { f: true }).took, null);
  assert.deepEqual(AX.tookOf('set_value', 'x', { ...field, secure: true }, { v: 'x' }).now, {}, 'never the value of a secure field');
  assert.deepEqual(AX.tookOf('press', '', field, undefined), { took: null, now: {} }, 'an older script without "after"');
});

const MAIL_FRONT = { app: 'Mail', bundle: 'com.apple.mail', pid: 501, windowId: 'w1', title: 'Nouveau message', passwordField: false };
async function withSession(opts = {}) {
  const k = makeCore({ platform: 'darwin', active: MAIL_FRONT, ...opts, answers: { session: 'once', ...(opts.answers || {}) } });
  assert.equal((await k.req('session.start', {})).ok, true);
  return k;
}

test('relay: ax.act answers whether it took; every error carries retrySafe', async () => {
  const k = await withSession({ extraCaps: { axRead: async () => MAC_RAW, axAct: async (a) => ({ done: true, after: a.action === 'set_value' ? { v: a.text } : { v: '1' } }) } });
  const t = await k.req('ax.tree', { app: 'Mail' });
  const to = t.result.elements.find((e) => e.name === 'À').ref;
  const r = await k.req('ax.act', { ref: to, action: 'set_value', text: 'zoe@example.com' });
  assert.equal(r.result.took, true);
  assert.equal(r.result.now.value, 'zoe@example.com');
  const box = await k.req('ax.act', { ref: t.result.elements.find((e) => e.name === 'Copie').ref, action: 'toggle' });
  assert.equal(box.result.took, true);
  const stale = await k.req('ax.act', { ref: '@zzzz1:e1', action: 'press' });
  assert.equal(stale.error.code, 'stale_ref');
  assert.equal(stale.error.retrySafe, true);
  assert.equal(retrySafe('internal'), false, 'an internal error may have happened half-way');
  assert.equal(retrySafe('window_changed'), true);
});

test('protocol 1.10: window ids, move, close, clipboard, display on a click', () => {
  assert.equal(PROTOCOL_REVISION, '1.10');
  for (const op of ['window.move', 'app.close', 'clipboard.read', 'clipboard.write']) assert.ok(OPS[op], op);
  assert.deepEqual(validateArgs('window.focus', { id: 'window:4242:0' }), { id: 'window:4242:0', title: '' });
  assert.deepEqual(validateArgs('window.focus', { title: 'Notes' }), { title: 'Notes' }, 'a title alone, as before');
  assert.throws(() => validateArgs('window.focus', { id: '$(rm -rf /)' }), /window id/);
  assert.throws(() => validateArgs('window.focus', {}), /title/);
  assert.deepEqual(validateArgs('window.move', { id: 'window:1:0', x: 10, y: 20, width: 800, height: 600 }), { id: 'window:1:0', title: '', x: 10, y: 20, width: 800, height: 600 });
  assert.throws(() => validateArgs('window.move', { id: 'window:1:0' }), /required/);
  assert.throws(() => validateArgs('window.move', { id: 'window:1:0', width: 5, height: 5 }), /range/);
  assert.throws(() => validateArgs('app.close', { name: 'x; rm -rf ~' }), /invalid application name/);
  assert.equal(validateArgs('clipboard.write', { text: 'a'.repeat(30_000) }).text.length, 20_000);
  assert.equal(validateArgs('mouse.click', { x: 1, y: 2, display: 1 }).display, 1);
  assert.equal(validateArgs('mouse.click', { x: 1, y: 2 }).display, undefined, 'not sent: the main screen, as before');
  assert.equal(nativeId('window:4242:0'), '4242');
  assert.equal(nativeId('screen:0:0'), null);
});

test('relay: window by id — must be listed now, its title through the rules; focus and move', async () => {
  const windows = [{ id: 'window:11:0', title: 'Rapport.docx - Word' }, { id: 'window:12:0', title: '1Password — Coffre' }];
  const calls = [];
  const k = await withSession({ extraCaps: { listWindows: async () => ({ windows }), focusWindowById: async (a) => { calls.push(['focus', a]); return { focused: true, by: 'id' }; }, moveWindow: async (a) => { calls.push(['move', a]); return { moved: true }; } } });
  k.core.owner = { ...k.core.owner, keepApps: ['Banque'] };
  const ok = await k.req('window.focus', { id: 'window:11:0' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.result.title, 'Rapport.docx - Word');
  assert.deepEqual(calls[0], ['focus', { id: 'window:11:0', title: 'Rapport.docx - Word' }]);
  assert.equal((await k.req('window.focus', { id: 'window:12:0' })).error.code, 'blocked_app', 'a password manager, by id too');
  assert.equal((await k.req('window.focus', { id: 'window:99:0' })).error.code, 'not_found');
  windows.push({ id: 'window:13:0', title: 'Banque en ligne' });
  assert.equal((await k.req('window.move', { id: 'window:13:0', x: 0, y: 0 })).error.code, 'keep_out');
  const mv = await k.req('window.move', { id: 'window:11:0', x: 0, y: 0, width: 1200, height: 800 });
  assert.equal(mv.ok, true);
  assert.equal(calls.at(-1)[1].width, 1200);
});

test('relay: closing an app is asked here (unless the bot opened it); refused apps are never closed', async () => {
  const closed = [];
  let answer = 'allow';
  const k = await withSession({ answers: { guard: () => Promise.resolve(answer) }, extraCaps: { closeApp: async (a) => { closed.push(a.name); return { asked: true }; } } });
  assert.equal((await k.req('app.close', { name: 'TextEdit' })).ok, true);
  assert.equal(k.prompts.at(-1).kind, 'guard:close');
  assert.deepEqual(closed, ['TextEdit']);
  const before = k.prompts.length;
  assert.equal((await k.req('app.open', { name: 'Calculator' })).ok, true);
  assert.equal((await k.req('app.close', { name: 'Calculator' })).ok, true);
  assert.equal(k.prompts.length, before, 'an app the bot opened itself: not asked again here');
  assert.equal((await k.req('app.close', { name: 'Terminal' })).error.code, 'blocked_app');
  answer = 'refuse';
  assert.equal((await k.req('app.close', { name: 'Notes' })).error.code, 'consent_refused');
  assert.deepEqual(closed, ['TextEdit', 'Calculator'], 'nothing closed when refused');
});

test('relay: the clipboard is asked every time; what is written is never logged', async () => {
  let clip = 'copied before';
  let answer = 'allow';
  const k = await withSession({ answers: { guard: () => Promise.resolve(answer) }, extraCaps: { clipboardRead: async () => ({ text: clip, length: clip.length }), clipboardWrite: async (a) => { clip = a.text; return { written: a.text.length }; } } });
  const r1 = await k.req('clipboard.read', {});
  assert.equal(r1.result.text, 'copied before');
  await k.req('clipboard.read', {});
  assert.equal(k.prompts.filter((p) => p.kind === 'guard:clipboard').length, 2, 'asked each time');
  const w = await k.req('clipboard.write', { text: 'Zc1-clip-text' });
  assert.equal(w.ok, true);
  assert.equal(clip, 'Zc1-clip-text');
  assert.match(k.prompts.at(-1).detail, /write 13 characters: Zc1-clip-text/, 'the owner sees what is written');
  assert.doesNotMatch(JSON.stringify(k.logs), /Zc1-clip-text/);
  answer = 'refuse';
  assert.equal((await k.req('clipboard.read', {})).error.code, 'consent_refused');
});

test('windows-extra: fixed programs, ids and the clipboard text off the command line', async () => {
  const runs = [];
  const fake = async (file, args, input) => { runs.push({ file, args, input }); return '{"done":true,"count":1}'; };
  const lin = createWindowExtraCaps({}, { platform: 'linux', run: fake, which: () => '/usr/bin/wmctrl' });
  await lin.focusWindowById({ id: 'window:77:0', title: 'x' });
  await lin.moveWindow({ id: 'window:77:0', title: 'x', x: 10, y: 20, width: null, height: null });
  await lin.closeApp({ name: 'gedit' });
  assert.deepEqual(runs.map((r) => [r.file, ...r.args]), [['wmctrl', '-i', '-a', '77'], ['wmctrl', '-i', '-r', '77', '-e', '0,10,20,-1,-1'], ['wmctrl', '-c', 'gedit']]);
  runs.length = 0;
  const win = createWindowExtraCaps({}, { platform: 'win32', run: fake });
  assert.equal((await win.focusWindowById({ id: 'window:77:0', title: 'x' })).focused, true);
  await win.closeApp({ name: 'notepad' });
  for (const r of runs) assert.doesNotMatch(r.args.join(' '), /notepad|"id"/, 'values on standard input');
  runs.length = 0;
  const mac = createWindowExtraCaps({}, { platform: 'darwin', run: fake });
  await mac.moveWindow({ id: 'window:1:0', title: 'Notes', x: 0, y: 0, width: 900, height: 700 });
  assert.doesNotMatch(runs[0].args.join(' '), /Notes/);
  assert.match(runs[0].input, /"title":"Notes"/);
  let board = '';
  const cb = createWindowExtraCaps({ clipboard: { readText: () => board, writeText: (t) => { board = t; } } });
  await cb.clipboardWrite({ text: 'hello' });
  assert.deepEqual(await cb.clipboardRead(), { text: 'hello', length: 5, truncated: false });
});
