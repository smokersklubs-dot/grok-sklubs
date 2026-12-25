import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import type { BotRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-owner-revisions-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.MAX_BOTS;

await import("../src/routes.js");
const { users, bots, rows } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { createGoal, goals, goalAction, goalRoundPrompt, goalPromptTrigger, goalNote, goalTools } = await import("../src/agent/goals.js");
const { setCriteria, reviewOf } = await import("../src/agent/goalcriteria.js");
const { memoryKeep } = await import("../src/agent/memorykeep.js");
const { answerSide } = await import("../src/agent/sidequestion.js");
const { rebuiltContext } = await import("../src/agent/session-rebuild.js");
const { decisionContext, decisionVersion, goalForTrigger } = await import("../src/agent/decision-context.js");
const { editMessage } = await import("../src/agent/editmessage.js");

const user = users.create("owner@tests.invalid", "Owner", "fake", "fr");
const fresh = () => bots.create(user.id, { name: "Quotations" });
const say = (bot: BotRecord, text: string, thread = 0) => rows.append(bot, { kind: "message", role: "user", text }, thread);
const progress = (bot: BotRecord, thread = 0) => {
  for (let n = 0; n < 36; n++) {
    say(bot, `Avancement ${n} ?`, thread);
    rows.append(bot, { kind: "message", role: "assistant", text: "Vérifications en cours. " + "x".repeat(420) }, thread);
  }
};
const side = async (bot: BotRecord, thread: number) => {
  let seen = "";
  await answerSide(bot, "Quelle quantité ?", thread, async (_b, _s, prompt) => { seen = prompt; return "Réponse test."; });
  assert.ok(seen.length <= 8100);
  return seen;
};

test("owner revision survives 36 exchanges, a new model session, side question and process restart", async () => {
  const b = fresh();
  const g = createGoal(b, { objective: "Devis de 1 000 unités.", origin: "user", thread: 0 });
  const queued = { kind: "system" as const, goalRound: g.id, text: goalRoundPrompt(g, 1) + "\n\n[Brief unchanged]", continuation: "restart" as const };
  say(b, "Livraison vendredi, transport inclus.");
  const revised = rows.append(b, { kind: "message", role: "user", text: "Finalement, 2 000.", origin: { kind: "voice", id: "", name: "Voice" } });
  const version = decisionVersion(g);
  progress(b);
  say(b, "/question Finalement 9999 ?");
  assert.equal(decisionVersion(g), version, "no status flood or side question changes a decision");
  const refreshed = goalPromptTrigger(queued, goals.byId(g.id)).text;
  assert.ok(refreshed.endsWith("[Brief unchanged]"));
  assert.match(refreshed, new RegExp('"seq":' + revised.seq + ',"date":'));
  const turn = { bot: b, generation: b.generation, thread: 0 };
  for (const text of [refreshed, goalNote(g, 2, false), rebuiltContext(turn, "Reprendre"), await side(b, 0)]) {
    assert.match(text, /Finalement, 2 000/);
    assert.match(text, /Livraison vendredi, transport inclus/);
    assert.doesNotMatch(text, /9999/);
  }
  assert.equal(decisionVersion(g), version);
  // A fresh Node process reads the same SQLite database. No in-memory transcript or provider.
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    const { decisionContext } = await import("./src/agent/decision-context.ts");
    console.log(decisionContext(${JSON.stringify(g)}));
  `], { encoding: "utf8", cwd: fileURLToPath(new URL("../", import.meta.url)), timeout: 30000 });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /Finalement, 2 000/);
  assert.match(child.stdout, /transport inclus/);
  assert.equal(goals.byId(g.id)?.rounds, 0, "read-only projections start no work");
  assert.equal(goalAction(b, g.id, "stop").status, "stopped");
  assert.doesNotMatch(rebuiltContext(turn, "Test"), /Finalement, 2 000/);
});

test("plain chat prioritizes the latest end of the transcript and preserves a correction outside 30 messages", async () => {
  const b = fresh();
  say(b, "Devis de 1000.");
  for (let i = 0; i < 28; i++) rows.append(b, { kind: "message", role: "assistant", text: "x".repeat(400) });
  say(b, "Finalement 2000.");
  const short = await side(b, 0);
  assert.match(short, /Finalement 2000/);
  assert.doesNotMatch(short, /Devis de 1000/);
  progress(b);
  assert.match(rebuiltContext({ bot: b, generation: b.generation, thread: 0 }, "Et maintenant ?"), /Finalement 2000/);
  assert.match(await side(b, 0), /Finalement 2000/);
});

test("isolate thread, bot, generation, goal, caller and origin; edits and removals replace original words", async () => {
  const b = fresh(), other = fresh();
  const thread = say(b, "Projet").seq;
  say(b, "Correction antérieure", thread);
  const g = createGoal(b, { objective: "Estimate", origin: "user", thread });
  say(b, "Correction privée principale");
  say(other, "Correction autre bot", thread);
  for (const kind of ["bot", "routine", "webhook", "member", "api", "email"] as const)
    rows.append(b, { kind: "message", role: "user", text: "Correction tierce", origin: { kind, id: "x", name: "Other" } }, thread);
  const before = say(b, "Correction 800", thread);
  editMessage(b, before.seq, "Correction 1600", () => false);
  rows.append(b, { kind: "message", role: "user", text: "Correction supprimée", deleted: true }, thread);
  const skip = say(b, "Correction confidentielle", thread);
  memoryKeep.skip(b.id, b.generation, skip.seq, true);
  say(b, "Correction abandonnée", thread);
  memoryKeep.bury(b.id, "Correction abandonnée");
  progress(b, thread);
  const turn = { bot: b, generation: b.generation, thread };
  for (const text of [goalRoundPrompt(g, 2), rebuiltContext(turn, "suite"), await side(b, thread)]) {
    assert.match(text, /Correction 1600/);
    assert.doesNotMatch(text, /Correction 800|antérieure|privée principale|autre bot|tierce|supprimée|confidentielle|abandonnée/);
  }
  for (const origin of ["api", "member"]) assert.equal(rebuiltContext({ ...turn, origin }, "suite"), "");
  assert.equal(rebuiltContext({ ...turn, generation: b.generation + 1 }, "suite"), "");
  assert.equal(rebuiltContext({ ...turn, bot: { ...b, userId: "other" } }, "suite"), "");
  assert.equal(goalForTrigger(g, { kind: "user", text: "x", api: { keyId: "outside", name: "outside" } }), null);
  const next = createGoal(b, { objective: "Another task", origin: "user", thread });
  assert.doesNotMatch(goalRoundPrompt(next, 1), /Correction 1600/);
});

test("a fresh owner change invalidates a pending review, status requests do not", async () => {
  for (const change of [false, true]) {
    const b = fresh();
    const g = createGoal(b, { objective: "Quotation", origin: "user", thread: 0 });
    setCriteria(g.id, ["Quantity", "Price", "Timing"]);
    say(b, "Quantity 1250");
    const tool = goalTools.find(t => t.spec.name === "goal_update")!;
    const out = await tool.run({ status: "complete", summary: "Checked", criteria_evidence: ["1250", "800 €", "Friday"] },
      { bot: b, user, depth: 0, signal: new AbortController().signal, thread: 0 });
    assert.equal(out.isError, undefined, String(out.content));
    assert.equal(goals.byId(g.id)?.status, "blocked");
    say(b, change ? "Quantity 2500 instead." : "Où en est-on ?");
    if (change) {
      assert.throws(() => goalAction(b, g.id, "accept"), { status: 409 });
      assert.equal(goals.byId(g.id)?.status, "blocked");
      assert.ok(reviewOf(g.id));
      assert.match(goalRoundPrompt(g, 2), /Quantity 2500 instead/);
    } else {
      assert.equal(goalAction(b, g.id, "accept").status, "complete");
      assert.equal(q.get("SELECT * FROM goal_review_inputs WHERE goal_id=?", g.id), undefined);
    }
  }
});

test("the linked mission stays current while its original round is queued", () => {
  const b = fresh();
  const thread = say(b, "Mission").seq;
  const g = createGoal(b, { objective: "Project", thread, origin: "mission" });
  q.run("INSERT INTO missions (id,user_id,created_by,title,goal,status,bot_id,created_at,updated_at) VALUES (?,?,?,?,?,'running',?,?,?)",
    "m1", user.id, user.id, "Quote", "Original title", b.id, 1, 1);
  q.run("INSERT INTO work_links (object_kind,object_id,kind,ref,target_bot_id,target_generation,target_thread,created_at) VALUES ('mission','m1','conversation',?,?,?,?,1)",
    "mission-launch:" + b.id, b.id, b.generation, thread);
  q.run("INSERT INTO work_links (object_kind,object_id,kind,ref,created_at) VALUES ('mission','m1','execution',?,1)", "goal:" + g.id);
  const version = decisionVersion(g);
  const first = goalRoundPrompt(g, 1) + "\n\n[Mission “Quote” (id m1) — entrusted to you by the owner]\nOriginal title";
  q.run("UPDATE missions SET goal='New terms', budget_usd=75, approvals='ask_first' WHERE id='m1'");
  const updated = goalPromptTrigger({ kind: "system", text: first, goalRound: g.id }, g).text;
  assert.match(updated, /New terms/);
  assert.match(updated, /"budget_usd":75/);
  assert.match(updated, /ask_first/);
  assert.doesNotMatch(updated, /Original title/);
  assert.notEqual(decisionVersion(g), version);
  assert.equal(decisionContext({ ...g, thread: 0 }), "");
  assert.equal(goals.dequeue(b, 0, g.id), null, "different thread rejected");
  assert.equal(goals.dequeue(b, thread, g.id)?.id, g.id);
  q.run("UPDATE missions SET status='stopped' WHERE id='m1'");
  assert.equal(goals.dequeue(b, thread, g.id), null, "stopped while queued");
  assert.equal(goals.byId(g.id)?.status, "blocked");
});
