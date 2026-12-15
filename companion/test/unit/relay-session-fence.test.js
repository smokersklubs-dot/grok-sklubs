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

test('pointer moves keep the expected window and never reach a changed or excluded foreground', async () => {
  const k = makeCore({ answers: { session: 'once' } });
  assert.ok((await k.req('session.start')).ok);
  const { app, pid, windowId } = k.fg.current;
  const point = { x: 20, y: 30, expect: { app, pid, windowId } };
  assert.ok((await k.req('mouse.move', point)).ok);
  k.fg.current = { ...k.fg.current, windowId: '0x2' };
  assert.equal((await k.req('mouse.move', point)).error?.code, 'window_changed');
  assert.ok((await k.req('guard.set', { keepApps: [app] })).ok);
  assert.equal((await k.req('mouse.move', { x: 20, y: 30 })).error?.code, 'keep_out');
  k.fg.current = null;
  assert.equal((await k.req('mouse.move', point)).error?.code, 'foreground_unknown');
  assert.deepEqual(k.calls.filter(c => c.name === 'mouseMove').map(c => c.args), [point]);
});

// Drive frameTick directly, so the tests need neither OS permissions nor wall-clock sleeps.
async function watching(options = {}) {
  const k = makeCore({ answers: { session: 'once' }, ...options });
  assert.ok((await k.req('session.start')).ok);
  k.core.scheduleFrame = () => {};
  const view = await k.req('view.start');
  assert.ok(view.ok);
  k.start = view.result;
  k.tick = () => k.core.frameTick(k.core.view);
  k.frames = () => k.sent.filter((m) => m.type === 'frame');
  return k;
}

test('a consented live view transmits guarded frames with capture age and bounded credits', async () => {
  let time = 20_000, n = 0;
  const k = await watching({ now: () => time, extraCaps: { captureFrame: async () => {
    time += 25;
    return { data: Buffer.from('ok'), hash: String(++n), width: 10, height: 10 };
  } } });
  assert.equal(k.start.guarded, true);
  await k.tick(); await k.tick();
  assert.equal(k.frames()[0].ageMs, 25);
  for (const seq of [99, 1.5, NaN, -1]) k.core.handleViewAck({ viewId: k.start.viewId, seq });
  await k.tick();
  assert.equal(k.frames().length, 2);
  k.core.handleViewAck({ viewId: k.start.viewId, seq: 2 });
  await k.tick();
  assert.equal(k.frames().length, 3);
  assert.equal((await watching({ autoConfirm: true })).start.guarded, false, 'the test grant never qualifies for the model');
});

test('a blocked or unknown foreground prevents capture, including fallback screenshots', async () => {
  for (const [active, code] of [
    [{ app: 'KeePassXC', title: 'Private' }, 'blocked_app'],
    [{ app: 'Firefox', title: 'Sign in', passwordField: true }, 'password_field'],
    [{ app: 'Sklubot', title: 'Approval' }, 'blocked_app'],
    [null, 'foreground_unknown'],
  ]) {
    const k = await watching({ active });
    await k.tick();
    assert.equal(k.core.view, null);
    assert.equal((await k.req('screen.capture')).error.code, code);
    assert.ok(!k.calls.some((c) => ['capture', 'captureFrame'].includes(c.name)));
    assert.equal(k.frames().length, 0);
  }
});

test('a window placed on the owner keep-out list is blocked on the next view too', async () => {
  const k = await watching();
  assert.ok((await k.req('guard.set', { keepApps: ['gedit'] })).ok);
  assert.equal(k.core.view, null);
  assert.ok((await k.req('view.start')).ok);
  await k.tick();
  assert.equal(k.core.view, null);
  assert.equal((await k.req('screen.capture')).error.code, 'keep_out');
  assert.equal(k.frames().length, 0);
});

test('a switch to a protected application while capturing discards the frame and ends the view', async () => {
  const b = barrier();
  const k = await watching({ extraCaps: { captureFrame: async () => { await b.pause(); return { data: Buffer.from('hidden') }; } } });
  const pending = k.tick(); await b.waiting;
  k.fg.current = { app: 'Bitwarden', title: 'Vault' };
  b.resume(); await pending;
  assert.equal(k.frames().length, 0);
  assert.equal(k.core.view, null);
});

test('a switch between allowed windows drops the ambiguous frame and the next tick succeeds', async () => {
  const k = await watching();
  const b = barrier();
  const original = k.fg.current;
  let reads = 0;
  k.fg.current = async () => {
    if (++reads === 1) { await b.pause(); return original; }
    return { ...original, windowId: '0x42' };
  };
  const pending = k.tick(); await b.waiting;
  b.resume(); await pending;
  assert.equal(k.frames().length, 0);
  await k.tick();
  assert.equal(k.frames().length, 1);
});

test('a late frame cannot cross Stop, new policy, disconnection or a view replacement', async () => {
  for (const action of ['stop', 'policy', 'offline', 'replace']) {
    const b = barrier();
    const k = await watching({ extraCaps: { captureFrame: async () => { await b.pause(); return { data: Buffer.from('hidden') }; } } });
    const pending = k.tick(); await b.waiting;
    if (action === 'stop') k.core.stop('hotkey');
    if (action === 'policy') await k.req('guard.set', { keepApps: ['gedit'] });
    if (action === 'offline') k.core.onDisconnected();
    if (action === 'replace') await k.req('view.start');
    b.resume(); await pending;
    assert.equal(k.frames().length, 0, action);
    if (action === 'replace') assert.notEqual(k.core.view.id, k.start.viewId);
    else assert.equal(k.core.view, null);
  }
});

test('a late capture error cannot stop the replacement view', async () => {
  const b = barrier();
  const k = await watching({ extraCaps: { captureFrame: async () => { await b.pause(); throw Error('old capture failed'); } } });
  const pending = k.tick(); await b.waiting;
  const next = await k.req('view.start');
  b.resume(); await pending;
  assert.equal(k.core.view.id, next.result.viewId);
  assert.equal(k.frames().length, 0);
});

test('the local consent dialog stops the view and invalidates a screenshot even after dismissal', async () => {
  const b = barrier();
  const k = await watching({ extraCaps: { capture: async () => { await b.pause(); return { data: Buffer.from('hidden') }; } } });
  const pending = k.req('screen.capture'); await b.waiting;
  assert.equal((await k.req('shell.run', { command: 'echo hello' })).error.code, 'command_refused');
  assert.equal(k.core.view, null);
  b.resume();
  assert.equal((await pending).error.code, 'consent_pending');
  assert.equal(k.frames().length, 0);
});

test('delayed local approval after Stop and unlock cannot persist a permission or create a session', async () => {
  const b = barrier();
  const k = makeCore({ answers: { session: async () => { await b.pause(); return 'always'; } } });
  const pending = k.req('session.start'); await b.waiting;
  k.core.stop('user'); k.core.unlock();
  b.resume();
  assert.equal((await pending).error.code, 'busy');
  assert.equal(k.core.session, null);
  assert.equal(k.bots.bot_a, undefined);
});

test('remote session.end invalidates an unanswered local approval even if the answer later says always', async () => {
  const b = barrier();
  const k = makeCore({ answers: { session: async () => { await b.pause(); return 'always'; } } });
  const pending = k.req('session.start'); await b.waiting;
  assert.equal((await k.req('session.end')).ok, true);
  b.resume();
  assert.equal((await pending).error.code, 'busy');
  assert.equal(k.core.session, null);
  assert.equal(k.bots.bot_a, undefined);
});
