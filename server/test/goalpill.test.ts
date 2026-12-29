import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Goal pill (Composer.tsx GoalPill): GET /bots/:id/goals?thread=N&open=1 returns the conversation's open goal
// (proposed/active/paused/limit/blocked) so the pill above the composer shows its state. Thread-filtered,
// closed goals drop out of the pill but stay in the full list; strangers see nothing.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-goalpill-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { createGoal } = await import("../src/agent/goals.js");

const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const stranger = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.byId(bots.create(owner.id, { name: "Plume" }).id)!;
const goal = createGoal(bot, { objective: "Finir le site vitrine", thread: 0, origin: "user" });

async function call(method: string, url: string, who: typeof owner | null, body?: unknown) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

test("goal pill: open goal of the thread, pause keeps it, stop removes it from the pill only", async () => {
  const pill = await call("GET", `/bots/${bot.id}/goals?thread=0&open=1`, owner);
  assert.equal(pill.status, 200, pill.text);
  assert.equal(pill.json.goal.id, goal.id);
  assert.equal(pill.json.goal.status, "active");
  assert.equal(pill.json.goal.objective, "Finir le site vitrine");

  const otherThread = await call("GET", `/bots/${bot.id}/goals?thread=7&open=1`, owner);
  assert.equal(otherThread.status, 200);
  assert.equal(otherThread.json.goal, null);

  const paused = await call("POST", `/bots/${bot.id}/goals/${goal.id}`, owner, { action: "pause" });
  assert.equal(paused.status, 200, paused.text);
  assert.equal(paused.json.goal.status, "paused");
  const pillPaused = await call("GET", `/bots/${bot.id}/goals?thread=0&open=1`, owner);
  assert.equal(pillPaused.json.goal.status, "paused");

  const stopped = await call("POST", `/bots/${bot.id}/goals/${goal.id}`, owner, { action: "stop" });
  assert.equal(stopped.status, 200, stopped.text);
  assert.equal(stopped.json.goal.status, "stopped");
  const pillGone = await call("GET", `/bots/${bot.id}/goals?thread=0&open=1`, owner);
  assert.equal(pillGone.json.goal, null);
  const full = await call("GET", `/bots/${bot.id}/goals?thread=0`, owner);
  assert.equal(full.json.goals.length, 1);
  assert.equal(full.json.goals[0].status, "stopped");
});

test("goal pill: strangers and anonymous see nothing", async () => {
  assert.equal((await call("GET", `/bots/${bot.id}/goals?thread=0&open=1`, stranger)).status, 404);
  assert.equal((await call("GET", `/bots/${bot.id}/goals?thread=0&open=1`, null)).status, 401);
});
