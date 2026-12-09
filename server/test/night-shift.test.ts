import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Mode nuit » (nightshift.ts): routines marked « la nuit » (and heavy work) wait for the night window; at the chosen
// morning time the main bot posts « Résumé de 7 h » of what was done overnight, once a day, with one push.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-night-"));
process.env.SESSION_SECRET = "night-secret-night-secret-night-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, rows, settings } = await import("../src/store.js");
const { routines, runs } = await import("../src/routines.js");
const { fireRoutine } = await import("../src/scheduler.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { takeDue } = await import("../src/routinepacing.js");
const { inNight, nextNightStart, nightDeferral, runNightSummaries, buildNightSummary } = await import("../src/nightshift.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-1", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", password: "password-1", locale: "en" }, "b");
const userId = (await call("GET", "/me")).json.user.id as string;
settings.saveProfile(userId, { timezone: "Europe/Paris" });
const main = (await call("GET", "/bots")).json.bots.find((b: { primary: boolean }) => b.primary);
await call("PATCH", `/bots/${main.id}`, { model: "script:script-1" });
const worker = (await call("POST", "/bots", { name: "Nox" })).json.bot;
await call("PATCH", `/bots/${worker.id}`, { model: "script:script-1" });
// 9 December 2026 in Paris (UTC+1): 15:00 is day, 23:30 is night, 07:01 the next morning is the summary.
const DAY_T = Date.UTC(2026, 11, 9, 14, 0);
const NIGHT_T = Date.UTC(2026, 11, 9, 22, 30);
const MORNING_T = Date.UTC(2026, 11, 10, 6, 1);

test("settings: defaults 22:00 → 07:00 and a summary at 07:00; times checked; other accounts untouched", async () => {
  const v = (await call("GET", "/night-shift")).json;
  assert.equal(v.enabled, false);
  assert.equal(v.start, "22:00"); assert.equal(v.end, "07:00"); assert.equal(v.summaryAt, "07:00");
  assert.equal(v.who, "lead"); assert.equal(v.heavy, true); assert.equal(v.push, true);
  assert.equal((await call("PUT", "/night-shift", { start: "25:00" })).status, 400);
  assert.equal((await call("PUT", "/night-shift", { start: "07:00", end: "07:00" })).status, 400);
  const on = (await call("PUT", "/night-shift", { enabled: true, botIds: [worker.id, "not-mine"] })).json;
  assert.equal(on.enabled, true);
  assert.deepEqual(on.botIds, [worker.id], "only bots of this team");
  assert.equal(on.timezone, "Europe/Paris");
  assert.equal((await call("GET", "/night-shift", undefined, "b")).json.enabled, false);
});

test("the window crosses midnight; the next start is tonight at 22:00 local", () => {
  const s = { start: "22:00", end: "07:00" };
  assert.equal(inNight(s, DAY_T, "Europe/Paris"), false);
  assert.equal(inNight(s, NIGHT_T, "Europe/Paris"), true);
  assert.equal(inNight(s, MORNING_T, "Europe/Paris"), false, "07:01: day again");
  assert.equal(new Date(nextNightStart(s, DAY_T, "Europe/Paris")!).toISOString(), "2026-12-09T21:00:00.000Z");
});

test("a routine marked « la nuit » waits for the night; heavy work too for the chosen bots; by hand never waits", async () => {
  const r = routines.create(worker.id, { name: "Gros export", prompt: "Exporte tout.", trigger: "cron", schedule: "0 15 * * *", timezone: "Europe/Paris" });
  const w = bots.byId(worker.id)!;
  assert.equal(nightDeferral(r, w, false, DAY_T), null, "not marked: runs as before");
  setRoutineOptions(r.id, { night: true });
  assert.equal(new Date(nightDeferral(r, w, false, DAY_T)!).toISOString(), "2026-12-09T21:00:00.000Z");
  assert.equal(nightDeferral(r, w, false, NIGHT_T), null, "inside the night: runs now");
  assert.equal(nightDeferral(r, w, true, DAY_T), null, "« Lancer maintenant » is a person's own work");
  const hook = routines.create(worker.id, { name: "Hook", prompt: "x", trigger: "webhook" });
  setRoutineOptions(hook.id, { night: true });
  assert.equal(nightDeferral(hook, w, false, DAY_T), null, "a webhook's data would be lost: never held");
  const heavy = routines.create(worker.id, { name: "Lourd", prompt: "x", trigger: "cron", schedule: "0 15 * * *", timezone: "Europe/Paris" });
  setRoutineOptions(heavy.id, { heavy: true });
  assert.ok(nightDeferral(heavy, w, false, DAY_T), "heavy work of a chosen bot waits");
  const mainHeavy = routines.create(main.id, { name: "Lourd principal", prompt: "x", trigger: "cron", schedule: "0 15 * * *", timezone: "Europe/Paris" });
  setRoutineOptions(mainHeavy.id, { heavy: true });
  assert.equal(nightDeferral(mainHeavy, bots.byId(main.id)!, false, DAY_T), null, "the main bot was not chosen");
  // Through the scheduler (now is day in Paris on 9 Dec only by chance, so check the real clock's answer).
  const fired = fireRoutine(routines.byId(r.id)!);
  const nowNight = inNight({ start: "22:00", end: "07:00" }, Date.now(), "Europe/Paris");
  if (!nowNight) {
    assert.equal(fired, "capped");
    assert.match(runs.list(r.id)[0].note, /Night shift: waits for the night/);
    const due = q.get<{ due_at: number; kind: string }>("SELECT due_at, kind FROM routine_pacing WHERE routine_id = ?", r.id)!;
    assert.equal(due.kind, "night");
    assert.deepEqual(takeDue(due.due_at + 1).filter((d) => d.routineId === r.id).map((d) => d.kind), ["night"]);
  } else assert.equal(fired, "fired");
});

test("« Résumé de 7 h »: what was done overnight, by bot, posted once by the main bot, with one push", async () => {
  const r = routines.create(worker.id, { name: "Veille nocturne", prompt: "x", trigger: "cron", schedule: "0 23 * * *", timezone: "Europe/Paris" });
  const ok = runs.start(r.id);
  q.run("UPDATE routine_runs SET status = 'done', at = ? WHERE id = ?", NIGHT_T, ok);
  const bad = routines.create(worker.id, { name: "Rapport", prompt: "x", trigger: "cron", schedule: "0 2 * * *", timezone: "Europe/Paris" });
  const ko = runs.start(bad.id);
  q.run("UPDATE routine_runs SET status = 'error', at = ? WHERE id = ?", NIGHT_T + 3600_000, ko);
  const old = runs.start(bad.id);
  q.run("UPDATE routine_runs SET status = 'done', at = ? WHERE id = ?", DAY_T, old); // before the night: not in it
  const sum = buildNightSummary(userId, MORNING_T);
  assert.equal(sum.title, "Résumé de 7 h");
  assert.match(sum.text, /Cette nuit \(22:00 → 07:01\)/);
  assert.match(sum.text, /- Nox : Fait \(1\) : Veille nocturne · En échec : Rapport/);
  const pushes: { title: string; body: string }[] = [];
  const push = async (_u: string, title: string, body: string) => { pushes.push({ title, body }); return 1; };
  assert.deepEqual(await runNightSummaries(MORNING_T - 2 * 60_000, push), [], "06:59: not yet");
  assert.deepEqual(await runNightSummaries(MORNING_T, push), [userId]);
  assert.deepEqual(await runNightSummaries(MORNING_T + 60_000, push), [], "once a day");
  const m = bots.byId(main.id)!;
  const posted = rows.all(m.id, m.generation).map((x) => x.body).filter((b) => b.kind === "message" && b.role === "assistant" && /Résumé de 7 h/.test(b.text));
  assert.equal(posted.length, 1);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].title, "Résumé de 7 h");
  assert.match(pushes[0].body, /Nox/);
  const preview = (await call("POST", "/night-shift/preview")).json;
  assert.ok(preview.title && preview.text);
});

test("« each bot »: every bot that worked posts its own part; a quiet night posts a calm line and no push", async () => {
  await call("PUT", "/night-shift", { who: "each" });
  q.run("UPDATE night_shift SET last_summary = NULL WHERE user_id = ?", userId);
  const pushes: string[] = [];
  await runNightSummaries(MORNING_T, async (_u, title) => { pushes.push(title); return 1; });
  const w = bots.byId(worker.id)!;
  assert.ok(rows.all(w.id, w.generation).some((x) => x.body.kind === "message" && /Résumé de 7 h/.test(x.body.text) && /Veille nocturne/.test(x.body.text)));
  // A night later with nothing done.
  const quietMorning = MORNING_T + 2 * 86_400_000;
  pushes.length = 0;
  await runNightSummaries(quietMorning, async (_u, title) => { pushes.push(title); return 1; });
  const m = bots.byId(main.id)!;
  assert.ok(rows.all(m.id, m.generation).some((x) => x.body.kind === "message" && /Nuit calme/.test(x.body.text)));
  assert.equal(pushes.length, 0, "nothing to say: no push");
});
