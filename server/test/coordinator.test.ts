import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Coordinator assignment (workboardroles.ts pickCoordinatorBot): a task or mission without a bot goes
// to the least-loaded agent bot of the account — after explicit bots and pinned roles, never over
// the per-bot running cap.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-coord-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "coord:coord-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { board } = await import("../src/workboard.js");
const { roles, pickCoordinatorBot } = await import("../src/workboardroles.js");
const { bots } = await import("../src/store.js");
import type { TurnRequest } from "../src/llm/types.js";

registerProvider({
  id: "coord", label: "Coord", models: ["coord-1"], available: () => true,
  async runTurn(req: TurnRequest) {
    req.onText?.("done");
    return { content: [{ type: "text", text: "done" }], stopReason: "end", model: "coord:coord-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string | null, method: string, url: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test" };
  if (who) headers.cookie = jars[who];
  const res = await api.request(url, {
    method, headers,
    body: body === undefined || method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const A = (m: string, u: string, b?: unknown) => call("a", m, u, b);

let userA = "";
let bot1 = "";
let bot2 = "";

function runningTask(botId: string, title: string): string {
  const { task } = board.create(userA, { title, botId });
  q.run("UPDATE board_tasks SET state = 'running', armed = 0 WHERE id = ?", task.id);
  return task.id;
}

/** Every agent bot of the account — signup auto-creates a primary bot, so never assume two. */
function agentIds(uid: string): string[] {
  return bots.list(uid, true).filter((b: any) => b.kind === "agent" && !b.hidden).map((b: any) => b.id);
}
function runningCount(botId: string): number {
  return q.get<{ n: number }>("SELECT COUNT(*) AS n FROM board_tasks WHERE bot_id = ? AND state = 'running'", botId)!.n;
}
let fillSeq = 0;
function fillTo(botId: string, target: number): void {
  while (runningCount(botId) < target) runningTask(botId, `fill ${++fillSeq}`);
}

test("setup: A with two bots", async () => {
  userA = (await call("a", "POST", "/auth/signup", { email: "alice@coord.example", name: "Alice", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  bot1 = (await A("POST", "/bots", { name: "Coord One" })).json.bot.id;
  bot2 = (await A("POST", "/bots", { name: "Coord Two" })).json.bot.id;
  assert.ok(bot1 && bot2);
});

test("an unassigned task is dispatched to the least-loaded bot", async () => {
  for (const id of agentIds(userA)) if (id !== bot2) fillTo(id, 1); // every other candidate busy, bot2 idle
  const { task } = board.create(userA, { title: "who takes this" });
  assert.equal(task.botId, null);
  const launched = board.launch(userA, [task.id]);
  assert.equal(launched[0].botId, bot2, "bot2 is the only idle candidate");
  assert.equal(launched[0].state, "running");
});

test("a pinned role holder still wins over the coordinator", async () => {
  runningTask(bot1, "busy two"); // bot1: 2 running, bot2: 1 running — the coordinator alone would pick bot2
  roles.set(userA, "code", { botId: bot1, pinned: true });
  const { task } = board.create(userA, { title: "code job", kind: "code" });
  const launched = board.launch(userA, [task.id]);
  assert.equal(launched[0].botId, bot1);
});

test("at the per-bot cap everywhere, the task stays waiting and unassigned", async () => {
  for (const id of agentIds(userA)) fillTo(id, 3); // every candidate at PER_BOT_RUNNING
  const { task } = board.create(userA, { title: "nobody free" });
  const launched = board.launch(userA, [task.id]);
  assert.equal(launched[0].state, "waiting");
  assert.equal(launched[0].botId, null);
});

test("an account with no agent bot gets no coordinator pick", async () => {
  assert.equal(pickCoordinatorBot("user-inconnu"), null);
});

test("a mission created without botId is taken by the coordinator (main bot on a tie)", async () => {
  const c = await call("c", "POST", "/auth/signup", { email: "carol@coord.example", name: "Carol", password: "mot-de-passe-test", acceptTerms: true });
  const carolId = c.json.user.id;
  const carolBot1 = (await call("c", "POST", "/bots", { name: "Carol One" })).json.bot.id;
  const carolBot2 = (await call("c", "POST", "/bots", { name: "Carol Two" })).json.bot.id;
  void carolBot1;
  const made = await call("c", "POST", "/missions", { title: "Coordinate me" });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.json.mission.botId, bots.primary(carolId)?.id, "all idle: the primary bot wins the coordinator tie");
  const explicit = await call("c", "POST", "/missions", { title: "Mine", botId: carolBot2 });
  assert.equal(explicit.json.mission.botId, carolBot2, "an explicit bot still wins");
});
