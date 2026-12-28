import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A passing problem of the AI provider in the middle of a goal (agent/goals.ts) or of a mission (chantierrunner.ts): the
// goal goes on with the automatic new try of failures.ts, within its limits; when that is over or not allowed it stops,
// and a mission says so with a card and tells its owner instead of staying « en cours » in silence.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-goaltrans-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "gt:gt-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
process.env.RETRY_BASE_MS = "5"; // the immediate tries of one model call: at once, they are not what is tested here
process.env.RETRY_MAX_WAIT_MS = "10";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS", "HOSTED_MODE", "OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { ProviderError } = await import("../src/llm/types.js");
const { api } = await import("../src/routes.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { bots, botQueue } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const f = await import("../src/agent/failures.js");
const { goals } = await import("../src/agent/goals.js");
const { runningThreads } = await import("../src/agent/loop.js");
const { commandAnswer } = await import("../src/telegram.js");
const { reconcileChantierGoals } = await import("../src/chantierrunner.js");
const { PLANNER_MARK } = await import("../src/chantierplanner.js");
const { REVIEW_MARK } = await import("../src/chantierchecks.js");
const { articleCardsPlan } = await import("../src/chantierexample.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { ChantierPlan, ChantierView } from "../src/chantiertypes.js";

const RETRY = { retryBaseMs: 60, retryMaxMs: 120, breakerOpenMs: 60_000 };
f.setFailureTiming(RETRY);
f.setFailurePush(() => undefined);
after(() => f.resetFailureState());

// The scripted model: a goal's round reports progress until `finishAt`; `down` makes every call fail like an outage.
let down = false;
/** The outage starts by itself once this many rounds went through. */
let failFrom = 2;
let finishAt = 99;
/** A bot whose failing round also leaves an action with an unknown outcome behind it. */
let unsure = "";
let plannerAnswer = "{}";
let ids = 0;
const rounds: string[] = [];
const textOf = (b: Block[]) => b.map((x) => (x.type === "text" ? x.text : "")).join("\n");
registerProvider({
  id: "gt", label: "Goal test", models: ["gt-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const done = (content: Block[]): TurnResult => ({ content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: "gt-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } });
    if (req.system.includes(PLANNER_MARK)) return done([{ type: "text", text: plannerAnswer }]);
    if (req.system.includes(REVIEW_MARK)) return done([{ type: "text", text: JSON.stringify({ criteria: [{ id: "k1", verdict: "pass", why: "sources.md : tailles et source présentes." }] }) }]);
    const last = req.messages[req.messages.length - 1];
    if (last.content.some((b) => b.type === "tool_result")) return done([{ type: "text", text: "Noté." }]);
    const said = textOf(last.content);
    if (rounds.length >= failFrom) { down = true; failFrom = Infinity; }
    if (down && unsure) q.run("INSERT OR IGNORE INTO executions (id, bot_id, user_id, tool, label, detail, action_hash, grant_by, quote, status, generation, thread, started_at) VALUES ('exe_unsure', ?, ?, 'bot_email_send', 'Send', '', 'h', '', '', 'uncertain', 1, 0, ?)", unsure, bots.byId(unsure)!.userId, Date.now());
    if (down) throw new ProviderError("OpenAI API error 503: Service Unavailable", { status: 503, transient: true });
    if (!said.includes("Goal mode")) return done([{ type: "text", text: "D'accord." }]);
    rounds.push(said);
    const out = /under "(chantiers\/[^"]+)\/"/.exec(req.messages.map((m) => textOf(m.content)).join("\n"))?.[1];
    if (out) { const full = resolveInWorkspace(ada, `${out}/sources.md`); mkdirSync(path.dirname(full), { recursive: true }); writeFileSync(full, "# Tailles\n- 1080 × 1350 (source : guide public).\n"); }
    const complete = !!out || rounds.length >= finishAt;
    return done([{ type: "tool_use", id: `u${++ids}`, name: "goal_update", input: { status: complete ? "complete" : "active", summary: complete ? "fini" : "ça avance", ...(complete ? { evidence: "fichier écrit et relu" } : {}) } }]);
  },
});

let jar = "", ada = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jar = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 800): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(20); }
  throw new Error(`timed out waiting for ${label}`);
}
const busy = (id: string) => runningThreads(id).length > 0 || botQueue.unfinished().some((r) => r.bot_id === id);
const incidents = (id: string) => q.all<{ status: string; retries: number }>("SELECT status, retries FROM bot_failures WHERE bot_id = ? ORDER BY first_at", id);
const start = async (name: string) => {
  rounds.length = 0; finishAt = 99; down = false; failFrom = 2; f.resetFailureState();
  const bot = (await call("POST", "/bots", { name })).json.bot.id as string;
  await call("POST", `/bots/${bot}/messages`, { text: "/objectif Ranger la bibliothèque de photos" });
  const goal = await until(() => goals.forBot(bot)[0], "the goal");
  return { bot, goal: goal.id };
};
const outage = (bot: string) => until(() => incidents(bot).length > 0, "the outage to be seen");

test("setup", async () => {
  assert.equal((await call("POST", "/auth/signup", { email: "objectif@example.invalid", name: "Alice", password: "mot-de-passe-test", locale: "fr" })).status, 200);
});

test("an outage in the middle of a goal: the goal goes on with the automatic try and finishes, every round counted", async () => {
  const { bot, goal } = await start("Une panne");
  await outage(bot);
  down = false;
  finishAt = rounds.length + 3;
  const g = await until(() => { const x = goals.byId(goal)!; return x.status !== "active" && !busy(bot) && x; }, "the goal to end");
  assert.equal(g.status, "complete", `${g.status}: ${g.reason}`);
  assert.equal(incidents(bot).at(-1)?.status, "resolved");
  assert.ok(g.rounds > rounds.length, `the failed round and the new try are counted too (${g.rounds} for ${rounds.length} that worked)`);
});

test("the outage lasts: the automatic tries are bounded, then the goal stops and says why", async () => {
  const { bot, goal } = await start("Panne longue");
  await outage(bot);
  const g = await until(() => { const x = goals.byId(goal)!; return x.status === "paused" && !busy(bot) && x; }, "the goal to stop");
  assert.match(g.reason, /503/);
  assert.equal(incidents(bot).at(-1)?.status, "waiting", "the incident has its card for the owner");
  const at = g.rounds;
  await sleep(400);
  assert.equal(goals.byId(goal)!.rounds, at, "nothing goes on behind the owner's back");
  // Resuming works as before.
  down = false; finishAt = rounds.length + 1;
  assert.equal((await call("POST", `/bots/${bot}/goals/${goal}`, { action: "resume" })).status, 200);
  await until(() => goals.byId(goal)!.status === "complete", "the goal to finish");
});

test("the owner pauses or stops the goal while the new try is planned: it stays that way", async () => {
  for (const [action, status] of [["pause", "paused"], ["stop", "stopped"]] as const) {
    f.setFailureTiming({ retryBaseMs: 700, retryMaxMs: 900 });
    const { bot, goal } = await start(`Panne et ${action}`);
    await outage(bot);
    await until(() => !busy(bot), "the failed turn to end");
    assert.equal((await call("POST", `/bots/${bot}/goals/${goal}`, { action })).status, 200);
    down = false;
    f.setFailureTiming(RETRY);
    const at = goals.byId(goal)!.rounds;
    await until(() => incidents(bot).at(-1)?.status === "resolved", "the automatic try");
    await until(() => !busy(bot), "idle");
    assert.equal(goals.byId(goal)!.status, status);
    assert.equal(goals.byId(goal)!.rounds, at);
  }
});

test("the owner stops the bot while the new try is planned (« Tout arrêter », Stop, « stop » typed, /stop of a phone channel): the goal stops too", async () => {
  const ways: [string, (bot: string) => Promise<unknown>][] = [
    ["stop-all", (bot) => call("POST", `/bots/${bot}/stop-all`, {})],
    ["stop", (bot) => call("POST", `/bots/${bot}/stop`, {})],
    ["typed", (bot) => call("POST", `/bots/${bot}/messages`, { text: "stop" })],
    ["channel", async (bot) => { commandAnswer(bots.byId(bot)!, "stop"); }],
  ];
  for (const [way, stop] of ways) {
    f.setFailureTiming({ retryBaseMs: 700, retryMaxMs: 900 });
    const { bot, goal } = await start(`Panne et ${way}`);
    await outage(bot);
    await until(() => !busy(bot), "the failed turn to end");
    assert.equal(goals.byId(goal)!.status, "active", way);
    await stop(bot);
    down = false;
    f.setFailureTiming(RETRY);
    const g = goals.byId(goal)!;
    assert.equal(g.status, "paused", way);
    await sleep(1000);
    await until(() => !busy(bot), "idle");
    assert.equal(goals.byId(goal)!.rounds, g.rounds, `${way}: nothing goes on behind the owner's back`);
    assert.equal(goals.byId(goal)!.status, "paused", way);
  }
});

test("the owner sets the incident aside while the new try is planned: the goal does not stay « active » with nobody behind it", async () => {
  f.setFailureTiming({ retryBaseMs: 30_000, retryMaxMs: 30_000 });
  const { bot, goal } = await start("Incident ignoré");
  await outage(bot);
  await until(() => !busy(bot), "the failed turn to end");
  const id = q.get<{ id: string }>("SELECT id FROM bot_failures WHERE bot_id = ?", bot)!.id;
  assert.equal((await call("POST", `/bots/${bot}/failures/${id}`, { action: "dismiss" })).status, 200);
  f.setFailureTiming(RETRY);
  down = false;
  await reconcileChantierGoals();
  assert.equal(goals.byId(goal)!.status, "paused");
  assert.match(goals.byId(goal)!.reason, /503/);
  assert.equal(busy(bot), false);
});

test("an action of the failed round has an unknown outcome: no new try, the goal stops for the owner", async () => {
  const { bot, goal } = await start("Résultat inconnu");
  unsure = bot;
  const g = await until(() => { const x = goals.byId(goal)!; return x.status !== "active" && !busy(bot) && x; }, "the goal to stop");
  unsure = ""; down = false;
  assert.equal(g.status, "paused");
  assert.equal(incidents(bot).at(-1)?.retries, 0);
  await sleep(300);
  assert.equal(goals.byId(goal)!.rounds, g.rounds);
});

test("the last round allowed fails: the goal does not go past its limit", async () => {
  const { bot, goal } = await start("Dernier tour");
  q.run("UPDATE bot_goals SET max_rounds = 3 WHERE id = ?", goal);
  const g = await until(() => { const x = goals.byId(goal)!; return x.status !== "active" && !busy(bot) && x; }, "the goal to stop");
  assert.equal(g.rounds, 3);
  assert.equal(g.status, "paused");
  down = false;
  await until(() => incidents(bot).at(-1)?.status === "resolved" && !busy(bot), "the automatic try");
  assert.equal(goals.byId(goal)!.rounds, 3);
  assert.equal(goals.byId(goal)!.status, "paused");
});

test("the server restarts while the new try is planned: the goal is not left « active » with nobody behind it", async () => {
  f.setFailureTiming({ retryBaseMs: 30_000, retryMaxMs: 30_000 });
  const { bot, goal } = await start("Panne et redémarrage");
  await outage(bot);
  await until(() => !busy(bot), "the failed turn to end");
  f.resetFailureState(); // the planned try lives in memory: a restart loses it
  f.setFailureTiming(RETRY);
  down = false; finishAt = rounds.length + 2;
  await reconcileChantierGoals();
  await sleep(200);
  assert.equal(goals.byId(goal)!.status, "active", "too early to tell: the new try may still come");
  assert.equal(busy(bot), false);
  q.run("UPDATE bot_failures SET last_at = last_at - 1200000 WHERE bot_id = ?", bot);
  q.run("UPDATE bot_goals SET updated_at = updated_at - 1200000 WHERE id = ?", goal);
  await reconcileChantierGoals();
  await until(() => goals.byId(goal)!.status === "complete", "the goal to go on by itself");
});

const view = async (id: string): Promise<ChantierView> => (await call("GET", `/chantiers/${id}`)).json;
async function mission(): Promise<{ id: string; goal: string }> {
  rounds.length = 0; down = true; failFrom = Infinity; f.resetFailureState();
  const cid = (await call("POST", "/bots", { name: "Cid" })).json.bot.id as string;
  const full = articleCardsPlan({ research: ada, build: ada, review: cid });
  const plan: ChantierPlan = { ...full, unknowns: [], tasks: full.tasks.slice(0, 1), edges: [] };
  plannerAnswer = JSON.stringify(plan);
  const r = await call("POST", "/chantiers", { title: "Étude", brief: "Étudier les tailles d'images.", plannerBotId: ada });
  const id = r.json.chantier.id as string;
  await until(async () => (await view(id)).chantier.status === "proposed", "the plan");
  const ok = await call("POST", `/chantiers/${id}/approve`, {});
  assert.equal(ok.status, 200, ok.text);
  return { id, goal: (await until(async () => (await view(id)).tasks[0]?.goalId, "the task's goal"))! };
}

test("a mission whose bot meets one short outage goes on to its end without asking anything", async () => {
  ada = (await call("POST", "/bots", { name: "Ada 0" })).json.bot.id;
  const { id } = await mission();
  await until(() => incidents(ada).length > 0, "the outage");
  down = false;
  const end = await until(async () => { const x = await view(id); return x.chantier.status === "done" && x; }, "the mission to finish");
  assert.equal(end.decisions.length, 0);
  assert.equal(end.tasks[0].attempts, 1);
});

test("a mission whose bot stays down: the owner gets a card (Reprendre / Arrêter la branche) and is told; Reprendre works", async () => {
  ada = (await call("POST", "/bots", { name: "Ada" })).json.bot.id;
  const { id, goal } = await mission();
  await until(() => goals.byId(goal)!.status === "paused" && !busy(ada), "the goal to stop after its tries");
  const v = await until(async () => { const x = await view(id); return x.decisions.some((d) => d.status === "open") && x; }, "the owner's card");
  const card = v.decisions.find((d) => d.status === "open")!;
  assert.deepEqual(card.options, ["resume", "stop_branch"]);
  assert.match(card.question, /503/);
  assert.equal(v.tasks[0].state, "blocked");
  assert.equal(v.chantier.status, "waiting_owner", "the mission no longer claims to be running");
  down = false;
  const r = await call("POST", `/chantiers/${id}/decisions/${card.id}`, { answer: "resume" });
  assert.equal(r.status, 200, r.text);
  const end = await until(async () => { const x = await view(id); return x.chantier.status === "done" && x; }, "the mission to finish");
  assert.equal(end.tasks[0].state, "accepted");
  assert.equal(end.tasks[0].attempts, 1, "the same attempt went on");
});

test("… and resuming the goal from its own card also puts the mission back to work", async () => {
  ada = (await call("POST", "/bots", { name: "Ada 2" })).json.bot.id;
  const { id, goal } = await mission();
  await until(async () => (await view(id)).decisions.some((d) => d.status === "open"), "the owner's card");
  await until(() => !busy(ada), "idle");
  down = false;
  assert.equal((await call("POST", `/bots/${ada}/goals/${goal}`, { action: "resume" })).status, 200);
  const end = await until(async () => { const x = await view(id); return x.chantier.status === "done" && x; }, "the mission to finish");
  assert.equal(end.decisions.filter((d) => d.status === "open").length, 0);
});

test("a mission already left paused in silence by an earlier version gets its card at the next check", async () => {
  ada = (await call("POST", "/bots", { name: "Ada 3" })).json.bot.id;
  const { id, goal } = await mission();
  await until(async () => (await view(id)).decisions.some((d) => d.status === "open"), "the owner's card");
  q.run("DELETE FROM chantier_decisions WHERE chantier_id = ?", id);
  q.run("UPDATE chantier_tasks SET state = 'running' WHERE chantier_id = ?", id);
  q.run("UPDATE chantiers SET status = 'running' WHERE id = ?", id);
  assert.equal(goals.byId(goal)!.status, "paused");
  await reconcileChantierGoals();
  await until(async () => (await view(id)).decisions.some((d) => d.status === "open"), "the card, again");
  assert.equal((await view(id)).tasks[0].state, "blocked");
});

test("the owner's own pause of a mission's goal opens no card", async () => {
  ada = (await call("POST", "/bots", { name: "Ada 4" })).json.bot.id;
  f.setFailureTiming({ retryBaseMs: 30_000, retryMaxMs: 30_000 });
  const { id, goal } = await mission();
  await until(() => incidents(ada).length > 0 && !busy(ada), "the outage");
  assert.equal((await call("POST", `/bots/${ada}/goals/${goal}`, { action: "pause" })).status, 200);
  await sleep(150);
  await reconcileChantierGoals();
  await sleep(100);
  const v = await view(id);
  assert.equal(v.decisions.filter((d) => d.status === "open").length, 0);
  assert.equal(v.tasks[0].state, "running");
  f.setFailureTiming(RETRY);
  assert.ok(bots.byId(ada));
});
