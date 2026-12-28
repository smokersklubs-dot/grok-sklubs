'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyEvent } = require('../packaged-event');

const repo = { id: 1457101253, full_name: 'smokersklubs-dot/grok-sklubs' };
const branch = 'codex/ollobu-fin-01-13-20261227';
const sha = 'a'.repeat(40);
const env = { GITHUB_EVENT_NAME: 'push', GITHUB_REPOSITORY: repo.full_name, GITHUB_REPOSITORY_ID: String(repo.id),
  GITHUB_REF: 'refs/heads/' + branch, GITHUB_SHA: sha };
const event = { repository: repo, ref: env.GITHUB_REF, after: sha, head_commit: { id: sha }, deleted: false, forced: false };
const pr = { number: 391, state: 'open', merged: false, head: { ref: branch, sha, repo }, base: { repo } };

test('packaged desktop still accepts internal PRs offline and refuses forks', async () => {
  const pull = { ...env, GITHUB_EVENT_NAME: 'pull_request' };
  await verifyEvent(pull, { pull_request: pr }, assert.fail, assert.fail);
  const fork = { head: { repo: { full_name: 'fork/grok-sklubs' } } };
  await assert.rejects(verifyEvent(pull, { pull_request: fork }, assert.fail, assert.fail));
});

test('packaged desktop accepts only a checkout attested by the open internal #391', async () => {
  let requests = 0;
  await verifyEvent(env, event, () => sha, async () => { requests++; return pr; });
  assert.equal(requests, 1);
  for (const patch of [
    { number: 392 }, { state: 'closed' }, { merged: true },
    { head: { ...pr.head, ref: 'main' } }, { head: { ...pr.head, sha: 'b'.repeat(40) } },
    { head: { ...pr.head, repo: { ...repo, full_name: 'fork/grok-sklubs' } } },
    { base: { repo: { ...repo, id: 1 } } },
  ]) await assert.rejects(verifyEvent(env, event, () => sha, async () => ({ ...pr, ...patch })));
  await assert.rejects(verifyEvent(env, event, () => sha, async () => { throw Error('offline'); }), /offline/);
});

test('packaged desktop rejects unrelated events and inconsistent push metadata before network access', async () => {
  let requests = 0;
  const getPull = async () => { requests++; return pr; };
  for (const patch of [
    { GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_EVENT_NAME: 'pull_request_target' },
    { GITHUB_REPOSITORY_ID: '99' }, { GITHUB_REPOSITORY: 'fork/grok-sklubs' }, { GITHUB_REF: 'refs/heads/main' },
  ]) await assert.rejects(verifyEvent({ ...env, ...patch }, event, () => sha, getPull));
  for (const patch of [
    { ref: 'refs/tags/desktop-v1' }, { repository: { ...repo, id: 1 } }, { deleted: true },
    { forced: true }, { after: 'b'.repeat(40) }, { head_commit: { id: 'b'.repeat(40) } },
  ]) await assert.rejects(verifyEvent(env, { ...event, ...patch }, () => sha, getPull));
  await assert.rejects(verifyEvent(env, event, () => 'b'.repeat(40), getPull));
  assert.equal(requests, 0);
});
