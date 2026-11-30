'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { serverBuildLabel, fetchServerBuild } = require('../../src/main/server-build');

test('the server build shown next to the Relais version: version and short commit, nothing made up', () => {
  assert.equal(serverBuildLabel({ ok: true, version: '0.1.0', commit: '40B4F2A9c1d2e3f4', builtAt: '2026-11-30T07:24:00.000Z' }), '0.1.0 · 40b4f2a');
  assert.equal(serverBuildLabel({ ok: true, version: '0.1.0', commit: 'unknown' }), '0.1.0');
  assert.equal(serverBuildLabel({ ok: true, status: 'ok', code: 'ok' }), null, 'an older server says nothing');
  assert.equal(serverBuildLabel({ version: '<b>1</b>' }), null);
  assert.equal(serverBuildLabel(null), null);
});

test('fetchServerBuild asks /api/health once, and a failure is just « not known »', async () => {
  const urls = [];
  const ok = async (url) => { urls.push(url); return { ok: true, json: async () => ({ ok: true, version: '0.1.0', commit: '40b4f2a' }) }; };
  assert.equal(await fetchServerBuild('https://bots.example.test', ok), '0.1.0 · 40b4f2a');
  assert.deepEqual(urls, ['https://bots.example.test/api/health']);
  assert.equal(await fetchServerBuild('https://x.test', async () => { throw new Error('down'); }), null);
  assert.equal(await fetchServerBuild('https://x.test', async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await fetchServerBuild('', ok), null);
});
