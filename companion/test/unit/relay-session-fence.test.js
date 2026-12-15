'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeCore } = require('./helpers');

function barrier() {
  let entered, resume;
  const waiting = new Promise((resolve) => { entered = resolve; });
  const blocked = new Promise((resolve) => { resume = resolve; });
  return { waiting, resume, pause: async () => { entered(); await blocked; } };
}

test('relay Stop during owner-idle guard prevents the waiting click', async () => {
  const b = barrier();
  const k = makeCore({ autoConfirm: true, extraCaps: { idleMs: async () => { await b.pause(); return 60_000; } } });
  assert.ok((await k.req('session.start', {})).ok);
  const click = k.req('mouse.click', { x: 1, y: 1 });
  await b.waiting;
  k.core.stop('user');
  b.resume();
  const r = await click;
  assert.equal(r.error.code, 'locked');
  assert.equal(k.calls.filter((c) => c.name === 'mouseClick').length, 0);
});

test('same bot cannot inherit a queued click from an ended session', async () => {
  const b = barrier();
  const k = makeCore({ autoConfirm: true, extraCaps: { idleMs: async () => { await b.pause(); return 60_000; } } });
  assert.ok((await k.req('session.start', {})).ok);
  const click = k.req('mouse.click', { x: 1, y: 1 });
  await b.waiting;
  await k.req('session.end', {});
  assert.ok((await k.req('session.start', {})).ok);
  b.resume();
  const r = await click;
  assert.equal(r.error.code, 'busy');
  assert.equal(k.calls.filter((c) => c.name === 'mouseClick').length, 0);
});

test('a change to safety policy during a guard invalidates the queued input', async () => {
  const b = barrier();
  const k = makeCore({ autoConfirm: true, extraCaps: { idleMs: async () => { await b.pause(); return 60_000; } } });
  await k.req('session.start', {});
  const click = k.req('mouse.click', { x: 1, y: 1 });
  await b.waiting;
  assert.ok((await k.req('guard.set', { terminal: true })).ok);
  b.resume();
  assert.equal((await click).error.code, 'busy');
  assert.equal(k.calls.filter((c) => c.name === 'mouseClick').length, 0);
});

test('Stop discards a late full-screen picture instead of sending it after revocation', async () => {
  const b = barrier();
  const k = makeCore({ autoConfirm: true, extraCaps: { capture: async () => { await b.pause(); return { data: Buffer.from('private'), width: 10, height: 10 }; } } });
  await k.req('session.start', {});
  const capture = k.req('screen.capture', {});
  await b.waiting;
  k.core.stop('user');
  b.resume();
  const r = await capture;
  assert.equal(r.error.code, 'locked');
  assert.equal(r.result, undefined);
});

test('a new session cannot receive the former session single-window picture', async () => {
  const b = barrier();
  const k = makeCore({ autoConfirm: true, extraCaps: { captureWindow: async () => { await b.pause(); return { data: Buffer.from('private'), width: 10, height: 10 }; } } });
  await k.req('session.start', {});
  const capture = k.req('screen.capture', { window: true });
  await b.waiting;
  await k.req('session.end', {});
  await k.req('session.start', {});
  b.resume();
  const r = await capture;
  assert.equal(r.error.code, 'busy');
  assert.equal(r.result, undefined);
});

test('unchanged active session still dispatches ordinary authorized input', async () => {
  const k = makeCore({ autoConfirm: true, extraCaps: { idleMs: async () => 60_000 } });
  await k.req('session.start', {});
  assert.ok((await k.req('mouse.click', { x: 1, y: 1 })).ok);
  assert.equal(k.calls.filter((c) => c.name === 'mouseClick').length, 1);
});
