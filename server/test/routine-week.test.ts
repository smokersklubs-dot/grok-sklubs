import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Semaine » (routineweek.ts): the week of every bot's scheduled and one-off runs, the same times as the calendar feed,
// routines that wait for something listed apart with what they wait for, nothing paused, nothing from another account.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-week-"));
process.env.SESSION_SECRET = "week-secret-week-secret-week-secret-xx";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { feedEvents } = await import("../src/routineical.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { stripePresets } = await import("../src/stripetrigger.js");

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", password: "password-123", locale: "en" }, "b");
const lea = (await call("GET", "/bots")).json.bots[0];
const max = (await call("POST", "/bots", { name: "Max" })).json.bot;
const other = (await call("GET", "/bots", undefined, "b")).json.bots[0];
// Monday 7 December 2026, 00:00 in Paris (23:00 UTC the day before).
const MONDAY = Date.UTC(2026, 11, 6, 23, 0);
const t0 = MONDAY - 86_400_000;
const add = (id: string, botId: string, name: string, trigger: string, extra: Record<string, unknown> = {}) => {
  q.run("INSERT INTO routines (id, bot_id, name, prompt, trigger, schedule, timezone, run_at, hook_token, enabled, created_at) VALUES (?, ?, ?, 'x', ?, ?, 'Europe/Paris', ?, ?, ?, ?)",
    id, botId, name, trigger, extra.schedule ?? "", extra.runAt ?? null, extra.hook ?? null, extra.off ? 0 : 1, t0);
};
add("w_daily", lea.id, "Veille", "cron", { schedule: "0 8 * * 1-5" });
add("w_weekly", max.id, "Point hebdo", "cron", { schedule: "30 17 * * 5" });
add("w_once", max.id, "Rappel", "once", { runAt: MONDAY + 2 * 86_400_000 + 10 * 3600_000 });
add("w_later", max.id, "Plus tard", "once", { runAt: MONDAY + 9 * 86_400_000 });
add("w_off", lea.id, "Éteinte", "cron", { schedule: "0 9 * * *", off: true });
add("w_hook", lea.id, "Paiement", "webhook", { hook: "tok_week" });
add("w_other", other.id, "Autre compte", "cron", { schedule: "0 6 * * *" });
stripePresets.set("w_hook", { event: "payment", minAmount: 1000, currency: "eur" });
// Main's night shift (nightshift.ts): a heavy routine of a chosen bot waits for the night window.
setRoutineOptions("w_weekly", { heavy: true });
setRoutineOptions("w_daily", { heavy: true });
assert.equal((await call("PUT", "/night-shift", { enabled: true, heavy: true, botIds: [max.id] })).status, 200);

test("a week: every run of every bot, in order, at the right local times", async () => {
  const w = (await call("GET", `/routines/week?from=${MONDAY}`)).json;
  assert.equal(w.from, MONDAY);
  assert.equal(w.end, MONDAY + 7 * 86_400_000);
  const daily = w.slots.filter((s: { routineId: string }) => s.routineId === "w_daily");
  assert.equal(daily.length, 5, "Monday to Friday");
  assert.equal(new Date(daily[0].at).toISOString(), "2026-12-07T07:00:00.000Z", "8:00 in Paris");
  assert.equal(daily[0].botId, lea.id);
  const weekly = w.slots.find((s: { routineId: string }) => s.routineId === "w_weekly");
  assert.equal(new Date(weekly.at).toISOString(), "2026-12-11T16:30:00.000Z");
  assert.equal(weekly.night, true, "heavy, on a bot the night shift holds: waits for the night");
  assert.equal(daily[0].night, false, "heavy too, but its bot is not one the night shift holds");
  assert.ok(w.slots.some((s: { routineId: string }) => s.routineId === "w_once"));
  assert.ok(!w.slots.some((s: { routineId: string }) => ["w_later", "w_off", "w_other"].includes(s.routineId)), "outside the week, paused, other account");
  assert.deepEqual(w.slots.map((s: { at: number }) => s.at), [...w.slots.map((s: { at: number }) => s.at)].sort((a: number, b: number) => a - b));
  // The same times as the calendar feed.
  const feed = feedEvents((await call("GET", "/me")).json.user.id, MONDAY).filter((e) => e.start < w.end).map((e) => e.start);
  assert.deepEqual(w.slots.map((s: { at: number }) => s.at), feed);
});

test("routines that wait for something are listed apart, with what they wait for", async () => {
  const w = (await call("GET", `/routines/week?from=${MONDAY}`)).json;
  assert.deepEqual(w.events.map((e: { routineId: string }) => e.routineId), ["w_hook"]);
  assert.equal(w.events[0].trigger, "webhook");
  assert.match(w.events[0].describe, /Quand un paiement Stripe d'au moins 1\s000\s€ réussit/);
});

test("another account sees only its own week; a paused bot's routines are left out", async () => {
  const theirs = (await call("GET", `/routines/week?from=${MONDAY}`, undefined, "b")).json;
  assert.ok(theirs.slots.every((s: { botId: string }) => s.botId === other.id));
  assert.equal(theirs.slots.length, 7);
  assert.equal((await call("POST", `/bots/${max.id}/pause`)).status, 200);
  const paused = (await call("GET", `/routines/week?from=${MONDAY}`)).json;
  assert.ok(!paused.slots.some((s: { botId: string }) => s.botId === max.id), "a paused bot runs nothing");
  assert.equal(paused.slots.length, 5);
});
