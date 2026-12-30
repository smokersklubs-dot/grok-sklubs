'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const REPO = 'smokersklubs-dot/grok-sklubs';
const REPO_ID = 1457101253;
const BRANCH = 'codex/ollobu-fin-01-13-20261227';

// The isolated push lane has no pull_request payload. Prove that the actual
// checkout is still the open internal #391 head before starting any desktop
// interaction. Use only public metadata, with no token and no redirect.
async function publicPull() {
  const res = await fetch('https://api.github.com/repos/' + REPO + '/pulls/391', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Ollobu-Windows-qualification' },
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  assert.equal(res.status, 200, 'Cannot verify the open PR #391 head');
  return res.json();
}

async function verifyEvent(env, event, checkout, getPull = publicPull) {
  assert.ok(env.GITHUB_REPOSITORY);
  if (env.GITHUB_EVENT_NAME === 'pull_request') {
    assert.equal(event.pull_request.head.repo.full_name, env.GITHUB_REPOSITORY);
    return;
  }
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REPOSITORY, REPO);
  assert.equal(env.GITHUB_REPOSITORY_ID, String(REPO_ID));
  assert.equal(env.GITHUB_REF, 'refs/heads/' + BRANCH);
  assert.equal(event.ref, env.GITHUB_REF);
  assert.equal(event.repository.full_name, REPO);
  assert.equal(event.repository.id, REPO_ID);
  assert.equal(event.deleted, false);
  assert.equal(event.forced, false);
  assert.match(env.GITHUB_SHA, /^[0-9a-f]{40}$/);
  assert.equal(event.after, env.GITHUB_SHA);
  assert.equal(event.head_commit.id, env.GITHUB_SHA);
  assert.equal(checkout(), env.GITHUB_SHA);
  const pr = await getPull();
  assert.equal(pr.number, 391);
  assert.equal(pr.state, 'open');
  assert.equal(pr.merged, false);
  assert.equal(pr.head.ref, BRANCH);
  assert.equal(pr.head.sha, env.GITHUB_SHA);
  for (const repo of [pr.head.repo, pr.base.repo]) {
    assert.equal(repo.full_name, REPO);
    assert.equal(repo.id, REPO_ID);
  }
}

async function assertPackagedEvent() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  await verifyEvent(process.env, event, () =>
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
}

module.exports = { assertPackagedEvent, verifyEvent };
