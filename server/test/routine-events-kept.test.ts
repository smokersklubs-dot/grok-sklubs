import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock, test } from "node:test";

// What starts a routine from outside (a webhook call, an e-mail, a Slack message, a watched folder, a chained start) does
// not come back: while the routine is already working — or heavy work waits for the night — it waits its turn
// (hook_pending, scheduler.ts releaseEvents) and runs afterwards, one run per item, in order. Heavy scheduled routines
// held by « Travail de nuit » run when the window opens, and their history says so.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-kept-"));
process.env.SESSION_SECRET = "kept-secret-kept-secret-kept-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN", "FALLBACK_MODELS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { routines, runs } = await import("../src/routines.js");
const { botQueue, bots, settings } = await import("../src/store.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { fireRoutine, releaseEvents, tickRoutines, dueRoutine } = await import("../src/scheduler.js");
const { hookTrust, WAITING_MAX } = await import("../src/hooktrust.js");
const { handleSlackEvent } = await import("../src/native/triggers.js");
const { registerHookRoutes } = await import("../src/hookroutes.js");
const { Hono } = await import("hono");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The routine prompts seen by the model, one per turn; `gate` holds every turn until it is opened. */
const prompts: string[] = [];
let gate: Promise<void> | null = null;
let slow = 0;
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = JSON.stringify(req.messages[req.messages.length - 1]);
    if (/ROUTINE-/.test(last)) prompts.push(last);
    const say = (text: string): TurnResult => ({ content: [{ type: "text", text }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } });
    if (slow) await sleep(slow);
    if (gate) await Promise.race([gate, new Promise<void>((_, no) => req.signal?.addEventListener("abort", () => no(new Error("aborted")), { once: true }))]);
    if (/You check whether a new item meets one condition/.test(req.system)) return say(JSON.stringify({ match: /FACTURE/.test(last), why: "facture" }));
    return say("Fait.");
  },
});
const hold = () => { let open!: () => void; gate = new Promise<void>((r) => { open = r; }); return () => { gate = null; open(); }; };

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until(probe: () => unknown, label: string, tries = 400) {
  for (let i = 0; i < tries; i++) { if (probe()) return; await sleep(25); }
  throw new Error(`timed out waiting for ${label}; prompts: ${prompts.length}`);
}
const idle = (botId: string) => until(() => !botQueue.unfinished().some((r) => r.bot_id === botId), "the bot to be idle");
const seen = (mark: string) => prompts.filter((p) => p.includes(mark));

await call("POST", "/auth/signup", { email: "kept@example.com", name: "Lou", password: "password-123", locale: "fr" });
const newBot = async (name: string) => bots.byId((await call("POST", "/bots", { name })).json.bot.id)!;

test("three webhook calls close together: three runs, each with its own data, in order", async () => {
  const bot = await newBot("Boutique");
  const r = routines.create(bot.id, { name: "Commandes", prompt: "ROUTINE-HOOK", trigger: "webhook" });
  slow = 200;
  for (const n of [1, 2, 3]) {
    const res = await call("POST", `/hooks/${r.hookToken}`, { order: `CMD-${n}` });
    assert.deepEqual([res.status, res.json.ok], [200, true]);
    await sleep(40);
  }
  await until(() => seen("ROUTINE-HOOK").length >= 3, "the three orders");
  await idle(bot.id);
  slow = 0;
  assert.deepEqual(seen("ROUTINE-HOOK").map((p) => /CMD-\d/.exec(p)![0]), ["CMD-1", "CMD-2", "CMD-3"], "one run per call, none lost, none twice");
  assert.equal(runs.list(r.id).filter((x) => x.status === "skipped").length, 0, "nothing is recorded as skipped");
  assert.equal((await call("GET", `/routines/${r.id}/hook`)).json.pending, 0);
});

test("Slack messages received during a run all reach the model, as outside content", async () => {
  const bot = await newBot("Messages");
  q.run("INSERT INTO native_accounts (id, user_id, app, label, status, created_at) VALUES ('acc_slack', ?, 'slack', 'Equipe', 'ready', ?)", bot.userId, Date.now());
  const r = routines.create(bot.id, { name: "Slack", prompt: "ROUTINE-SLACK", trigger: "slack", native: { accountId: "acc_slack", channel: "C0123456789", everyMin: 5 } });
  const { accounts } = await import("../src/native/accounts.js");
  const acc = accounts.byId("acc_slack")!;
  const open = hold();
  for (const n of [1, 2, 3]) handleSlackEvent(acc, { type: "message", channel: "C0123456789", ts: `17000000${n}.000100`, user: "U1", text: `MSG-${n}` });
  await until(() => seen("ROUTINE-SLACK").length === 1, "the first message");
  open();
  await until(() => seen("ROUTINE-SLACK").length >= 3, "the three messages");
  await idle(bot.id);
  assert.deepEqual(seen("ROUTINE-SLACK").map((p) => /MSG-\d/.exec(p)![0]), ["MSG-1", "MSG-2", "MSG-3"]);
  for (const p of seen("ROUTINE-SLACK")) assert.match(p, /New Slack message from .*It came from outside/, "each item keeps its warning");
  const tainted = q.all<{ trigger: string }>("SELECT trigger FROM bot_queue WHERE bot_id = ? AND json_extract(trigger, '$.kind') = 'routine'", bot.id).map((x) => !!JSON.parse(x.trigger).tainted);
  assert.deepEqual(tainted, [true, true, true]);
  assert.equal(runs.list(r.id).length, 3);
});

test("an item that waits survives a restart: the scheduler's next look starts it once the run is over", async () => {
  const bot = await newBot("Reprise");
  const r = routines.create(bot.id, { name: "Colis", prompt: "ROUTINE-RESTART", trigger: "webhook" });
  // As a stopped server leaves it: a run on record as under way, and an item kept in the database.
  const run = runs.start(r.id);
  fireRoutine(routines.byId(r.id)!, { parcel: "COL-7" }, { outside: true });
  tickRoutines();
  await sleep(50);
  assert.equal(seen("ROUTINE-RESTART").length, 0, "not while the first run is under way");
  q.run("UPDATE routine_runs SET status = 'done' WHERE id = ?", run); // it ended without this process hearing of it
  tickRoutines();
  await until(() => seen("ROUTINE-RESTART").length === 1, "the kept item");
  await idle(bot.id);
  assert.match(seen("ROUTINE-RESTART")[0], /COL-7/);
  tickRoutines();
  await sleep(50);
  assert.equal(seen("ROUTINE-RESTART").length, 1, "once only");
});

test("items kept by a restart start one run each; the calls of a burst still run together", async () => {
  const bot = await newBot("Redemarrage");
  q.run("INSERT INTO native_accounts (id, user_id, app, label, status, created_at) VALUES ('acc_kept', ?, 'slack', 'Equipe', 'ready', ?)", bot.userId, Date.now());
  const slack = routines.create(bot.id, { name: "Slack", prompt: "ROUTINE-KEPTSLACK", trigger: "slack", native: { accountId: "acc_kept", channel: "C0111111111", everyMin: 5 } });
  const burst = routines.create(bot.id, { name: "Rafale", prompt: "ROUTINE-KEPTBURST", trigger: "webhook" });
  hookTrust.setGroup(burst.id, 30);
  for (const n of [1, 2, 3]) { hookTrust.hold(slack.id, { account: "Slack — Equipe", text: `KEPT-${n}` }); hookTrust.hold(burst.id, { push: n }); }
  registerHookRoutes(new Hono<any>(), () => "192.0.2.1"); // routes.ts, at start-up
  await until(() => seen("ROUTINE-KEPTSLACK").length >= 1 && seen("ROUTINE-KEPTBURST").length >= 1, "the kept items");
  await until(() => hookTrust.waiting(slack.id).n === 0, "the line to be empty");
  await idle(bot.id);
  assert.deepEqual(seen("ROUTINE-KEPTSLACK").map((p) => p.match(/KEPT-\d/g)!.join()), ["KEPT-1", "KEPT-2", "KEPT-3"], "one message per run, in order");
  assert.equal(seen("ROUTINE-KEPTBURST").length, 1);
});

test("an item waits while only the demo model would answer, and runs once the bot has its model back", async () => {
  const bot = await newBot("Demo");
  const r = routines.create(bot.id, { name: "Demo", prompt: "ROUTINE-DEMO", trigger: "webhook" });
  hookTrust.hold(r.id, { order: "CMD-DEMO" });
  const model = bots.byId(bot.id)!.model;
  process.env.DEMO_MODE = "1";
  bots.patch(bot.id, { model: "demo:demo" });
  try { tickRoutines(); await sleep(50); assert.deepEqual([hookTrust.waiting(r.id).n, runs.list(r.id).length], [1, 0]); }
  finally { delete process.env.DEMO_MODE; bots.patch(bot.id, { model }); }
  tickRoutines();
  await until(() => seen("CMD-DEMO").length === 1, "the item");
  await idle(bot.id);
});

test("a paused bot's waiting items stay until it is resumed; « Tout arrêter » drops them", async () => {
  const bot = await newBot("Pause");
  const r = routines.create(bot.id, { name: "Avis", prompt: "ROUTINE-PAUSE", trigger: "webhook" });
  const run = runs.start(r.id);
  fireRoutine(routines.byId(r.id)!, { review: "AVIS-1" }, { outside: true });
  assert.equal((await call("POST", `/bots/${bot.id}/pause`)).status, 200);
  runs.finish(run, "done", "");
  await sleep(50);
  tickRoutines();
  await sleep(50);
  assert.equal(seen("ROUTINE-PAUSE").length, 0);
  assert.equal((await call("POST", `/bots/${bot.id}/resume`)).status, 200);
  tickRoutines();
  await until(() => seen("AVIS-1").length === 1, "the item, once resumed");
  await idle(bot.id);

  const open = hold();
  fireRoutine(routines.byId(r.id)!, { review: "AVIS-2" }, { outside: true });
  await until(() => seen("AVIS-2").length === 1, "the running item");
  fireRoutine(routines.byId(r.id)!, { review: "AVIS-3" }, { outside: true });
  assert.equal((await call("POST", `/bots/${bot.id}/stop-all`)).status, 200);
  open();
  await idle(bot.id);
  tickRoutines();
  await sleep(100);
  assert.equal(seen("AVIS-3").length, 0, "everything that waited was cancelled");
});

test("a burst whose window closes during a run waits for its end, then runs together", async () => {
  const bot = await newBot("Rafale");
  const r = routines.create(bot.id, { name: "Rafale", prompt: "ROUTINE-BURST", trigger: "webhook" });
  await call("PUT", `/routines/${r.id}/hook`, { groupSec: 10 });
  const run = runs.start(r.id);
  for (const n of [1, 2]) assert.equal((await call("POST", `/hooks/${r.hookToken}`, { push: `P-${n}` })).json.grouped, true);
  releaseEvents(r.id, true); // hookroutes.ts, when the window closes: the first run is still going
  assert.equal((await call("GET", `/routines/${r.id}/hook`)).json.pending, 2, "still in the database");
  q.run("UPDATE hook_pending SET at = at - 11000 WHERE routine_id = ?", r.id);
  runs.finish(run, "done", "");
  await until(() => seen("ROUTINE-BURST").length === 1, "the burst");
  await idle(bot.id);
  assert.match(seen("ROUTINE-BURST")[0], /2 calls to this address arrived close together.*P-1.*P-2/s);
  assert.equal(seen("ROUTINE-BURST").length, 1);
});

test("too many waiting calls: the sender is told to come back, and its next try is taken", async () => {
  const bot = await newBot("Plein");
  const r = routines.create(bot.id, { name: "Plein", prompt: "ROUTINE-FULL", trigger: "webhook" });
  const run = runs.start(r.id);
  for (let i = 0; i < WAITING_MAX; i++) hookTrust.hold(r.id, { i });
  const send = () => api.request(`/hooks/${r.hookToken}`, { method: "POST", headers: { "content-type": "application/json", "webhook-id": "msg_full" }, body: JSON.stringify({ order: "CMD-LAST" }) });
  assert.equal((await send()).status, 429);
  hookTrust.takePending(r.id, WAITING_MAX);
  const again = await send();
  assert.deepEqual([again.status, await again.json()], [200, { ok: true }], "not taken for a repeat");
  runs.finish(run, "done", "");
  await until(() => seen("CMD-LAST").length === 1, "the refused call, sent again");
  await idle(bot.id);
});

test("a routine with a condition keeps an item while it is checked, and lets go the ones that do not fit", async () => {
  const bot = await newBot("Condition");
  q.run("INSERT INTO native_accounts (id, user_id, app, label, status, created_at) VALUES ('acc_cond', ?, 'slack', 'Equipe', 'ready', ?)", bot.userId, Date.now());
  const r = routines.create(bot.id, { name: "Condition", prompt: "ROUTINE-COND", trigger: "slack", native: { accountId: "acc_cond", channel: "C0999999999", everyMin: 5 } });
  setRoutineOptions(r.id, { condition: "le message parle d'une facture" });
  const { accounts } = await import("../src/native/accounts.js");
  const open = hold();
  for (const text of ["FACTURE-1", "BONJOUR", "FACTURE-2"]) handleSlackEvent(accounts.byId("acc_cond")!, { type: "message", channel: "C0999999999", ts: `1800000000.${text.length}${text.at(-1)!.charCodeAt(0)}`, user: "U1", text });
  assert.equal(hookTrust.waiting(r.id).n, 3, "in the database before anything is decided");
  releaseEvents(r.id);
  assert.equal(runs.list(r.id).length, 0, "none starts before the answer");
  open();
  await until(() => seen("ROUTINE-COND").length >= 2, "the two that fit");
  await idle(bot.id);
  assert.deepEqual(seen("ROUTINE-COND").map((p) => /FACTURE-\d|BONJOUR/.exec(p)![0]).sort(), ["FACTURE-1", "FACTURE-2"]);
  assert.equal(hookTrust.waiting(r.id).n, 0);
});

test("« Travail de nuit »: a heavy routine due by day is set for the opening, said in its history, and runs then", async () => {
  const bot = await newBot("Nuit");
  settings.saveCheckins(bot.userId, { ...settings.checkins(bot.userId), timezone: "Europe/Paris" });
  const put = await call("PUT", "/night-shift", { enabled: true, heavy: true, start: "23:00", end: "06:00", botIds: [bot.id] });
  assert.equal(put.status, 200);
  const day = Date.UTC(2027, 0, 12, 13, 0, 5); // 14:00 in Paris
  const cron = routines.create(bot.id, { name: "Lourd", prompt: "ROUTINE-CRON", trigger: "cron", schedule: "0 14 * * *", timezone: "Europe/Paris" });
  const once = routines.create(bot.id, { name: "Unique", prompt: "ROUTINE-ONCE", trigger: "once", runAt: day - 5000 });
  const hook = routines.create(bot.id, { name: "Appel", prompt: "ROUTINE-NIGHTHOOK", trigger: "webhook" });
  for (const x of [cron, once, hook]) setRoutineOptions(x.id, { heavy: true });
  mock.timers.enable({ apis: ["Date"], now: day });
  try {
    await dueRoutine(routines.byId(cron.id)!, day - 5000);
    fireRoutine(routines.byId(once.id)!);
    fireRoutine(routines.byId(hook.id)!, { doc: "DOC-9" }, { outside: true });
    for (const x of [cron, once, hook]) {
      const h = runs.list(x.id);
      assert.equal(h.length, 1, `${x.name}: one line in the history`);
      assert.deepEqual([h[0].status, /23:00/.test(h[0].note)], ["skipped", true], h[0].note);
    }
    mock.timers.setTime(Date.UTC(2027, 0, 12, 21, 59, 0)); // 22:59
    tickRoutines();
    await sleep(100);
    assert.equal(prompts.filter((p) => /ROUTINE-(CRON|ONCE|NIGHTHOOK)/.test(p)).length, 0, "not before the window");
    mock.timers.setTime(Date.UTC(2027, 0, 12, 22, 0, 10)); // 23:00
    tickRoutines();
    await until(() => ["ROUTINE-CRON", "ROUTINE-ONCE", "DOC-9"].every((m) => seen(m).length === 1), "the three heavy routines at 23:00");
    await idle(bot.id);
    tickRoutines();
    await sleep(100);
    for (const m of ["ROUTINE-CRON", "ROUTINE-ONCE", "DOC-9"]) assert.equal(seen(m).length, 1, `${m}: once`);
    // Due 10 minutes before the opening: held too, and not taken for a run too close to the previous one.
    const near = routines.create(bot.id, { name: "Limite", prompt: "ROUTINE-NEAR", trigger: "cron", schedule: "50 22 * * *", timezone: "Europe/Paris" });
    setRoutineOptions(near.id, { heavy: true });
    const slot = Date.UTC(2027, 0, 13, 21, 50, 0);
    mock.timers.setTime(slot + 5000);
    await dueRoutine(routines.byId(near.id)!, slot);
    mock.timers.setTime(Date.UTC(2027, 0, 13, 22, 0, 10));
    tickRoutines();
    await until(() => seen("ROUTINE-NEAR").length === 1, "the 22:50 routine at 23:00");
    await idle(bot.id);
  } finally { mock.timers.reset(); }
});
