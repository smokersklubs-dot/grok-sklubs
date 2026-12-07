'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDeepLink, findDeepLink, createLinkRequests, shown, REQUEST_TTL_MS } = require('../../src/main/deep-link');

test('only sklubot://relier is an action', () => {
  for (const ok of ['sklubot://relier', 'sklubot://relier/', 'SKLUBOT://RELIER', '  sklubot://relier  ']) {
    assert.deepEqual(parseDeepLink(ok), { action: 'link', dropped: false }, ok);
  }
  for (const bad of [
    'sklubot://relay', 'sklubot://relier/x', 'sklubot://relier/../relier', 'sklubot:relier', 'sklubot:/relier',
    'sklubot://relier@evil.example', 'sklubot://user@relier', 'sklubot://relier:443', 'sklubot://relierx', 'sklubot://',
    'sklubot://pair/ABCD-EFGH', 'sklubot://relier%2F', 'sklubot://relier\\x',
  ]) {
    assert.deepEqual(parseDeepLink(bad), { action: null, reason: 'unknown' }, bad);
  }
  for (const other of ['https://sklubot.sklubs.fr/relier', 'file:///etc/passwd', 'relier', '', '--flag', 42, null, undefined, {}, 'x'.repeat(3000)]) {
    assert.deepEqual(parseDeepLink(other), { action: null, reason: 'not_ours' }, String(other).slice(0, 40));
  }
});

test('a query string or fragment is dropped unread: the result carries no code, account or server', () => {
  for (const raw of [
    'sklubot://relier?code=ABCD-EFGH',
    'sklubot://relier/?code=ABCD-EFGH&account=attacker@example.com&server=https://evil.example',
    'sklubot://relier#token=abc',
    'sklubot://relier?',
  ]) {
    const r = parseDeepLink(raw);
    assert.deepEqual(r, { action: 'link', dropped: true }, raw);
    assert.deepEqual(Object.keys(r).sort(), ['action', 'dropped']);
    assert.ok(!JSON.stringify(r).includes('ABCD'), 'nothing of the query string comes out');
  }
  // A query string does not make an unknown path acceptable.
  assert.equal(parseDeepLink('sklubot://pair?relier').action, null);
});

test('the link is found anywhere in a command line (second-instance reorders and adds Chromium switches)', () => {
  assert.equal(findDeepLink(['/opt/Sklubot/sklubot', '--original-process-start-time=1', 'sklubot://relier/']), 'sklubot://relier/');
  assert.equal(findDeepLink(['C:\\Sklubot.exe', 'SKLUBOT://relier', '--allow-file-access-from-files']), 'SKLUBOT://relier');
  assert.equal(findDeepLink(['electron', '.', '--no-sandbox']), null);
  assert.equal(findDeepLink(null), null);
  assert.equal(findDeepLink([1, {}, 'https://x']), null);
});

test('a request is taken once, and only while fresh', () => {
  let t = 1000;
  const r = createLinkRequests({ now: () => t });
  assert.equal(r.take(), false, 'nothing asked');
  r.request();
  assert.equal(r.pending, true);
  assert.equal(r.take(), true);
  assert.equal(r.take(), false, 'taken once');
  r.request();
  t += REQUEST_TTL_MS + 1;
  assert.equal(r.pending, false);
  assert.equal(r.take(), false, 'a sign-in much later does not ask');
});

test('what goes to the log is short and has no control characters', () => {
  assert.equal(shown('sklubot://x\n\u0007' + 'a'.repeat(500)).length, 120);
  assert.ok(!/[\n\u0007]/.test(shown('a\nb\u0007')));
});
