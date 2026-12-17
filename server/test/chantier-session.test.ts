import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PlanTask } from "../src/chantiertypes.js";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-chantier-session-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;

await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, users, rows } = await import("../src/store.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { createGoal } = await import("../src/agent/goals.js");
const { attempts, chantiers, decisions, tasks } = await import("../src/chantiers.js");
const { answerDecision, onGoalEnd, reconcileChantierGoals, resumeChantiers, setChantierAsk, stopChantier } =
  await import("../src/chantierrunner.js");

function fixture(tag: string, review = false) {
  const owner = users.create(tag + "@example.test", "Test", "unused");
  const bot = bots.create(owner.id, { name: "Writer" });
  const task: PlanTask = {
    key: "report", title: "Report", role: "other", botId: bot.id,
    reviewerBotId: review ? bots.create(owner.id, { name: "Reviewer" }).id : "",
    deliverable: "report.md", resources: [],
    contract: { input: "Brief", output: "report.md", scope: ["Only this report"],
      checks: [{ id: "file", kind: "file_exists", label: "Report exists", path: "report.md" }],
      criteria: review ? [{ id: "review", text: "Report has a title" }] : [] },
  };
  const { id } = chantiers.create(owner.id, { title: "Restart", brief: "Report", plannerBotId: bot.id });
  chantiers.set(id, { status: "running", plan: { observations: [], assumptions: [], unknowns: [], requirements: [],
    maxAttempts: 1, tasks: [task], edges: [] } });
  tasks.create(id, task);
  const thread = rows.append(bot, { kind: "message", role: "assistant", text: "Working" }, 0).seq;
  const goal = createGoal(bot, { objective: task.title, origin: "chantier", thread });
  attempts.start(id, task.key, 1, bot.id, goal.id);
  tasks.set(id, task.key, { state: "running", attempts: 1, thread, goalId: goal.id });
  const out = resolveInWorkspace(bot.id, "chantiers/" + id + "/report/report.md");
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, "# Ready");
  // The goal ended but the in-process event was lost.
  q.run("UPDATE bot_goals SET status = 'complete' WHERE id = ?", goal.id);
  return { owner, bot, id, goal };
}

function assertQuarantined(id: string) {
  assert.equal(chantiers.byId(id)?.status, "waiting_owner");
  assert.equal(tasks.get(id, "report")?.state, "blocked");
  assert.deepEqual(attempts.of(id).map(a => a.result), ["blocked"]);
  assert.deepEqual(decisions.openFor(id, "report").map(d => d.options), [["retry", "stop_branch"]]);
}

test("restart rejects a previous conversation's completion, even with valid files; no duplicate retry", async () => {
  const { owner, bot, id, goal } = fixture("restart");
  bots.resetConversation(bot.id);
  resumeChantiers();
  await new Promise<void>(resolve => setImmediate(resolve));
  await onGoalEnd(goal.id);
  await reconcileChantierGoals();
  assertQuarantined(id);
  stopChantier(owner.id, id);
});

test("a valid completion in the current session is still accepted once", async () => {
  const { id, goal } = fixture("current");
  await Promise.all([onGoalEnd(goal.id), onGoalEnd(goal.id)]);
  assert.equal(chantiers.byId(id)?.status, "done");
  assert.deepEqual(attempts.of(id).map(a => a.result), ["accepted"]);
  assert.equal(decisions.openCount(id), 0);
});

test("a conversation reset during review invalidates the late verdict", async () => {
  const { owner, id, goal, bot } = fixture("review", true);
  let asked = 0;
  setChantierAsk(async () => {
    asked++;
    bots.resetConversation(bot.id);
    return JSON.stringify({ criteria: [{ id: "review", verdict: "pass", why: "report.md starts with # Ready" }] });
  });
  try {
    await onGoalEnd(goal.id);
    assert.equal(asked, 1);
    assertQuarantined(id);
  } finally { setChantierAsk(null); }
  stopChantier(owner.id, id);
});

test("resuming a stale goal leaves the card open and does not dispatch a replacement", async () => {
  const { owner, id, goal, bot } = fixture("resume");
  q.run("UPDATE bot_goals SET status = 'blocked' WHERE id = ?", goal.id);
  await onGoalEnd(goal.id);
  const [card] = decisions.openFor(id, "report");
  bots.resetConversation(bot.id);
  assert.throws(() => answerDecision(owner.id, id, card.id, "resume"), { status: 409 });
  assert.equal(decisions.get(id, card.id)?.status, "open");
  assert.equal(tasks.get(id, "report")?.state, "blocked");
  assert.equal(attempts.of(id).length, 1);
  answerDecision(owner.id, id, card.id, "stop_branch");
  assert.equal(chantiers.byId(id)?.status, "stopped");
});

test("an owner resuming a capped goal while a review is pending prevents a premature completion", async () => {
  const { owner, id, goal } = fixture("cap", true);
  q.run("UPDATE bot_goals SET status = 'limit' WHERE id = ?", goal.id);
  setChantierAsk(async () => {
    // Simulate persistence of a resume while the original review is awaiting I/O.
    q.run("UPDATE bot_goals SET status = 'active' WHERE id = ?", goal.id);
    return JSON.stringify({ criteria: [{ id: "review", verdict: "pass", why: "report.md starts with # Ready" }] });
  });
  try {
    await onGoalEnd(goal.id);
    assert.equal(tasks.get(id, "report")?.state, "running");
    assert.deepEqual(attempts.of(id).map(a => a.result), ["running"]);
    assert.equal(chantiers.byId(id)?.status, "running");
  } finally { setChantierAsk(null); }
  stopChantier(owner.id, id);
});

test("a goal linked to a different owner is quarantined before a review request", async () => {
  const { owner, id, goal } = fixture("mismatch", true);
  const other = users.create("other@example.test", "Other", "unused");
  q.run("UPDATE bot_goals SET user_id = ? WHERE id = ?", other.id, goal.id);
  let asked = 0;
  setChantierAsk(async () => { asked++; return "{}"; });
  try {
    await onGoalEnd(goal.id);
    assert.equal(asked, 0);
    assertQuarantined(id);
    assert.equal(chantiers.owned(other.id, id), null);
  } finally { setChantierAsk(null); }
  stopChantier(owner.id, id);
});

test("a resume card cannot create a fresh attempt after the original goal has stopped", async () => {
  const { owner, id, goal } = fixture("stopped");
  q.run("UPDATE bot_goals SET status = 'blocked' WHERE id = ?", goal.id);
  await onGoalEnd(goal.id);
  const [card] = decisions.openFor(id, "report");
  q.run("UPDATE bot_goals SET status = 'stopped' WHERE id = ?", goal.id);
  assert.throws(() => answerDecision(owner.id, id, card.id, "resume"), { status: 409 });
  assert.equal(decisions.get(id, card.id)?.status, "open");
  assert.equal(tasks.get(id, "report")?.goalId, goal.id);
  assert.equal(attempts.of(id).length, 1);
  answerDecision(owner.id, id, card.id, "stop_branch");
});
