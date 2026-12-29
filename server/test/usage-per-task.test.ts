import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// V1-058 « Ressources par tâche terminée » (usagepertask.ts): per finished task — routine run, background task,
// work-board task — the average time, cost and tokens of what is really recorded, last 7 days against the 7 before,
// a point a day, « not enough data » under 3 tasks, and one account only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-v1058-"));
process.env.SESSION_SECRET = "v1058-secret-v1058-secret-v1058-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { usagePerTask, MIN_TASKS } = await import("../src/usagepertask.js");

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", password: "password-123", locale: "en" }, "b");
const me = q.get<{ id: string }>("SELECT id FROM users WHERE email = 'owner@example.com'")!.id;
const them = q.get<{ id: string }>("SELECT id FROM users WHERE email = 'other@example.com'")!.id;
const bot = (await call("GET", "/bots")).json.bots[0];
const theirBot = (await call("GET", "/bots", undefined, "b")).json.bots[0];
const DAY = 86_400_000, MIN = 60_000;
const NOW = Date.UTC(2026, 11, 9, 15, 0);
const T0 = Date.UTC(2026, 11, 9); // today, UTC
q.run("INSERT INTO routines (id, bot_id, name, prompt, trigger, schedule, timezone, created_at) VALUES ('r1', ?, 'Point', 'x', 'cron', '0 8 * * *', 'UTC', ?)", bot.id, NOW);
q.run("INSERT INTO routines (id, bot_id, name, prompt, trigger, schedule, timezone, created_at) VALUES ('r2', ?, 'Theirs', 'x', 'cron', '0 8 * * *', 'UTC', ?)", theirBot.id, NOW);
let n = 0;
const run = (routine: string, end: number, ms: number, usd: number, status = "done") => {
  const id = `run_${++n}`;
  q.run("INSERT INTO routine_runs (id, routine_id, at, status, cost_usd) VALUES (?, ?, ?, ?, ?)", id, routine, end - ms, status, usd);
  q.run("INSERT INTO routine_run_ends (run_id, ended_at) VALUES (?, ?)", id, end);
};
const bg = (owner: string, end: number, ms: number, helper: string | null, state = "done") =>
  q.run("INSERT INTO bg_tasks (id, bot_id, helper_id, title, goal, state, generation, created_at, updated_at) VALUES (?, ?, ?, 't', 'g', ?, 0, ?, ?)", `bg_${++n}`, owner, helper, state, end - ms, end);
const use = (user: string, helper: string, tokIn: number, tokOut: number, usd: number, est = 0) =>
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, est_cost_usd) VALUES (?, ?, ?, 'm', ?, ?, 0, ?, ?)", user, helper, NOW, tokIn, tokOut, usd, est);
const board = (user: string, end: number, ms: number, state = "done") =>
  q.run("INSERT INTO board_tasks (id, user_id, title, state, created_at, updated_at, started_at, ended_at) VALUES (?, ?, 't', ?, ?, ?, ?, ?)", `bt_${++n}`, user, state, end - ms, end, end - ms, end);

test("too few finished tasks: no averages, no trend (« pas encore assez de données »)", () => {
  run("r1", T0 + 3600_000, 2 * MIN, 0.1);
  const r = usagePerTask(me, NOW);
  assert.equal(r.minTasks, MIN_TASKS);
  assert.equal(r.current.tasks, 1);
  assert.equal(r.current.time.value, null);
  assert.equal(r.current.time.n, 1);
  assert.deepEqual(r.trend, { time: null, cost: null, tokens: null });
  assert.equal(r.days.length, 14);
  assert.equal(r.days[13].day, "2026-12-09");
  assert.equal(r.days[13].ms, 2 * MIN, "the day's point shows even with one task");
});

test("only what is recorded: routine time and cost, background tokens and cost, board time only", () => {
  // this week (window [Dec 3, Dec 10)): 2 more routine runs, 2 background tasks with usage, 1 board task
  run("r1", T0 - 1 * DAY, 4 * MIN, 0.2);
  run("r1", T0 - 2 * DAY, 6 * MIN, 0.3);
  run("r1", T0 - 2 * DAY, 1 * MIN, 9, "error"); // not finished well: left out
  bg(bot.id, T0 - 3 * DAY, 10 * MIN, "helper_a"); use(me, "helper_a", 900, 100, 0.4);
  bg(bot.id, T0 - 3 * DAY, 20 * MIN, "helper_b"); use(me, "helper_b", 2500, 500, 0.5, 0.1);
  bg(bot.id, T0 - 3 * DAY, 30 * MIN, null); // no helper: time only
  bg(bot.id, T0 - 3 * DAY, 30 * MIN, "helper_c", "failed"); // not done: left out
  board(me, T0 - 4 * DAY, 60 * MIN);
  board(me, T0 - 4 * DAY, 60 * MIN, "blocked"); // not done: left out
  // someone else's work never counts
  run("r2", T0 - 1 * DAY, 99 * MIN, 99); bg(theirBot.id, T0 - 1 * DAY, 99 * MIN, "helper_x"); use(them, "helper_x", 9e6, 9e6, 99); board(them, T0 - 1 * DAY, 99 * MIN);
  const r = usagePerTask(me, NOW);
  assert.equal(r.current.tasks, 7);
  assert.deepEqual(r.current.kinds, { routine: 3, background: 3, board: 1 });
  assert.equal(r.current.time.n, 7);
  assert.equal(r.current.time.value, ((2 + 4 + 6 + 10 + 20 + 30 + 60) * MIN) / 7);
  assert.equal(r.current.cost.n, 5, "3 routine runs + 2 background tasks with usage lines");
  assert.ok(Math.abs(r.current.cost.value! - (0.1 + 0.2 + 0.3 + 0.4 + 0.6) / 5) < 1e-9, "an estimate counts with the cost");
  assert.equal(r.current.tokens.n, 2, "tokens are known for background tasks only");
  assert.equal(r.current.tokens.value, null, "2 < 3: not enough to say");
  assert.equal(r.previous.tasks, 0);
  assert.deepEqual(r.trend, { time: null, cost: null, tokens: null }, "nothing the week before");
});

test("trend: last 7 days against the 7 before, per measure", () => {
  for (const d of [8, 9, 10]) run("r1", T0 - d * DAY, 10 * MIN, 0.5); // the week before: 10 min and 0.50 $ each
  bg(bot.id, T0 - 13 * DAY, 10 * MIN, "helper_old"); use(me, "helper_old", 1, 1, 0.5);
  run("r1", T0 - 14 * DAY, 10 * MIN, 50); // before the two windows: out
  const r = usagePerTask(me, NOW);
  assert.equal(r.previous.tasks, 4);
  assert.equal(r.previous.time.value, 10 * MIN);
  assert.equal(r.previous.cost.value, 0.5);
  assert.equal(r.trend.time, Math.round(((132 / 7 - 10) / 10) * 1000) / 1000, "about 19 min on average now against 10");
  assert.equal(r.trend.cost, Math.round((0.32 - 0.5) / 0.5 * 1000) / 1000);
  assert.equal(r.trend.tokens, null);
  assert.equal(r.days[0].day, "2026-11-26");
  assert.equal(r.days[0].tasks, 1, "the first day of the previous week");
});

test("the route answers for the signed-in account only", async () => {
  const a = await call("GET", "/usage/per-task");
  assert.equal(a.status, 200);
  assert.equal(a.json.days.length, 14);
  const b = await call("GET", "/usage/per-task", undefined, "b");
  assert.equal(b.status, 200);
  assert.ok(b.json.days.every((d: { tasks: number }) => d.tasks <= 3), "only their own work, of today");
});
