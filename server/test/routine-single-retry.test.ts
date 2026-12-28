import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, mock, test } from "node:test";

// One owner for each new try of a routine: the scheduler (routinepacing.ts) for a scheduled run, so work is never done
// twice after a passing failure; none at all for a run its owner stopped, or one a restart left to them. And the new
// tries the coordinator (agent/failures.ts) plans for everything else survive a restart.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-onetry-"));
process.env.SESSION_SECRET = "onetry-secret-onetry-secret-onetry-secret";
delete process.env.NO_SCHEDULER;
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.RETRY_BASE_MS = "20"; // the immediate tries of a model call
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN", "FALLBACK_MODELS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { ProviderError } = await import("../src/llm/types.js");
const { NoAiError } = await import("../src/freeservice.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const f = await import("../src/agent/failures.js");
const loop = await import("../src/agent/loop.js");
const { routines, runs } = await import("../src/routines.js");
const { activeTurns, botQueue, bots } = await import("../src/store.js");
const { RETRY_DELAYS_MS, pendingTry } = await import("../src/routinepacing.js");
const { fireRoutine, startScheduler, tickRoutines } = await import("../src/scheduler.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { commandAnswer } = await import("../src/telegram.js");
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Card, Row } from "../src/shared.js";

const RETRY_MS = 60;
f.setFailureTiming({ retryBaseMs: RETRY_MS, retryMaxMs: RETRY_MS * 2, breakerOpenMs: 60_000 });
f.setFailurePush(() => undefined);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `down`: the provider answers 503 (`downFor`: only for a request that carries these words); `hang`: a turn waits until it is stopped. `done`: the turns that went through. */
let down = false, hang = false, downFor = "", noAi = "";
const done: string[] = [];
let hanging = 0;
const provider = (id: string): LlmProvider => ({
  id, label: id, models: [`${id}-1`], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (noAi) throw new NoAiError(noAi);
    if (id === "script" && (down || (downFor && JSON.stringify(req.messages.at(-1)).includes(downFor)))) throw new ProviderError("Script API error 503: Service Unavailable", { status: 503, transient: true });
    if (hang) { hanging++; await new Promise<void>((_, no) => req.signal?.addEventListener("abort", () => no(new Error("aborted")), { once: true })); }
    done.push(`${id} ${JSON.stringify(req.messages.slice(-3))}`);
    return { content: [{ type: "text", text: "Rapport envoyé." }], stopReason: "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
registerProvider(provider("script"));
registerProvider(provider("alt"));

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until(probe: () => unknown, label: string, tries = 600) {
  for (let i = 0; i < tries; i++) { if (probe()) return; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (botId: string) => until(() => !loop.isRunning(botId) && !botQueue.unfinished().some((r) => r.bot_id === botId), "the bot to be idle");
const lastRun = (id: string) => runs.list(id)[0];
const cardsOf = (botId: string) => q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'card'", botId).map((r) => (JSON.parse(r.body) as Extract<Row["body"], { kind: "card" }>).card).filter((c): c is Extract<Card, { type: "failure" }> => c.type === "failure");
/** A daily routine; those of the tests before are switched off (a later look of the scheduler is about this one). */
const daily = (botId: string, prompt: string) => (q.run("UPDATE routines SET enabled = 0"), routines).create(botId, { name: prompt, prompt, trigger: "cron", schedule: "0 8 * * *", timezone: "UTC" });
const ran = (prompt: string) => done.filter((d) => d.includes(prompt)).length;

await call("POST", "/auth/signup", { email: "onetry@example.com", name: "Lou", password: "password-123", locale: "fr" });
const newBot = async (name: string) => { const b = (await call("POST", "/bots", { name })).json.bot; await call("PATCH", `/bots/${b.id}`, { model: "script:script-1" }); return bots.byId(b.id)!; };
/** The scheduler's look, as if it were `ms` later. */
async function later(ms: number) { mock.timers.enable({ apis: ["Date"], now: Date.now() + ms }); try { tickRoutines(); await sleep(150); } finally { mock.timers.reset(); } }
after(() => f.resetFailureState());

test("Stop on a scheduled routine: said as stopped, not a failure, and never started again on its own", async () => {
  const bot = await newBot("Stoppe");
  const r = daily(bot.id, "TRAVAIL-STOP");
  hang = true; hanging = 0;
  assert.equal(fireRoutine(routines.byId(r.id)!), "fired");
  await until(() => hanging === 1, "the run to be under way");
  hang = false;
  assert.equal((await call("POST", `/bots/${bot.id}/stop`)).status, 200);
  await idle(bot.id);
  assert.equal(lastRun(r.id).status, "skipped");
  assert.equal(lastRun(r.id).note, "Arrêtée à ta demande.");
  assert.equal(pendingTry(r.id), null, "no new try is planned");
  assert.equal(routines.byId(r.id)!.failures, 0, "a stop is not a failure");
  await later(RETRY_DELAYS_MS[0] + 60_000);
  await idle(bot.id);
  assert.equal(ran("TRAVAIL-STOP"), 0, "it stays stopped");
});

test("a run a restart cut off in the middle of an action waits for its owner: no new try, no failure counted", async () => {
  const bot = await newBot("Coupe");
  const r = daily(bot.id, "TRAVAIL-COUPE");
  const runId = runs.start(r.id);
  const job = botQueue.add(bot.id, { kind: "routine", name: r.name, text: r.prompt, runId })!;
  botQueue.start(job);
  activeTurns.begin(bot.id);
  activeTurns.acted(bot.id);
  q.run("INSERT INTO turn_unprotected (bot_id, call_id, tool, label, thread, started_at) VALUES (?, 'c1', 'screen_click', 'Cliquer', 0, ?)", bot.id, Date.now());
  loop.recoverInterruptedTurns();
  await idle(bot.id);
  assert.equal(lastRun(r.id).status, "error", "the history keeps it as cut off");
  assert.match(lastRun(r.id).note, /pas rejouée/);
  assert.equal(pendingTry(r.id), null, "« pas rejouée » is true");
  assert.equal(routines.byId(r.id)!.failures, 0);
  await later(RETRY_DELAYS_MS[0] + 60_000);
  await idle(bot.id);
  assert.equal(ran("TRAVAIL-COUPE"), 0);
});

test("a passing failure of a scheduled routine: one new try, the scheduler's, and the work is done once", async () => {
  const bot = await newBot("Panne");
  const mate = await newBot("Collegue");
  await call("PATCH", `/bots/${mate.id}`, { model: "alt:alt-1" });
  const r = daily(bot.id, "TRAVAIL-PANNE");
  const before = done.length;
  down = true;
  fireRoutine(routines.byId(r.id)!);
  await until(() => lastRun(r.id)?.status === "error", "the failure");
  await idle(bot.id);
  down = false;
  assert.equal(pendingTry(r.id)?.kind, "retry");
  const at = pendingTry(r.id)!.at, card = cardsOf(bot.id).at(-1);
  await sleep(RETRY_MS * 5);
  await idle(bot.id);
  const early = done.length - before; // before the scheduler's try, here or on a teammate
  await later(RETRY_DELAYS_MS[0] + 10_000);
  await until(() => lastRun(r.id).status === "done", "the scheduler's try");
  await idle(bot.id);
  await sleep(RETRY_MS * 5);
  await later(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0));
  await idle(bot.id);
  assert.equal(done.length - before, 1, `the work is done once (${early} before the scheduler's try)`);
  assert.equal(early, 0);
  assert.equal(pendingTry(r.id), null);
  assert.equal(card?.status, "retrying");
  assert.ok(Math.abs((card!.retryAt ?? 0) - at) < 5000, "the card gives the time of the only try there is");
  assert.equal(cardsOf(bot.id).at(-1)?.status, "resolved");
});

test("two failures then a success: one new try each time, and no incident is left announcing a try", async () => {
  f.resetFailureState();
  const bot = await newBot("Deux");
  const r = daily(bot.id, "TRAVAIL-DEUX");
  const before = done.length;
  down = true;
  fireRoutine(routines.byId(r.id)!);
  await until(() => lastRun(r.id)?.status === "error", "the first failure");
  await idle(bot.id);
  await later(RETRY_DELAYS_MS[0] + 10_000);
  await until(() => runs.list(r.id).filter((x) => x.status === "error").length === 2, "the second failure");
  await idle(bot.id);
  down = false;
  await later(RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1] + 60_000);
  await until(() => done.length === before + 1, "the second try");
  await idle(bot.id);
  tickRoutines();
  assert.equal(done.length, before + 1);
  assert.equal(routines.byId(r.id)!.failures, 0);
  assert.deepEqual(f.failures.open(bot.id), []);
});

test("the owner presses « Réessayer » before the scheduler's try: that try is dropped", async () => {
  const bot = await newBot("Bouton");
  const r = daily(bot.id, "TRAVAIL-BOUTON");
  down = true;
  fireRoutine(routines.byId(r.id)!);
  await until(() => lastRun(r.id)?.status === "error", "the failure");
  await idle(bot.id);
  down = false;
  const before = done.length;
  assert.equal((await call("POST", `/bots/${bot.id}/failures/${cardsOf(bot.id).at(-1)!.failureId}`, { action: "retry" })).status, 200);
  await until(() => done.length === before + 1, "the owner's try");
  await idle(bot.id);
  await later(RETRY_DELAYS_MS[0] + 10_000);
  await idle(bot.id);
  assert.equal(done.length, before + 1, "not done a second time");
  assert.equal(pendingTry(r.id), null);
});

test("Stop also drops the new try set for a routine that is not running", async () => {
  f.resetFailureState();
  const bot = await newBot("Attente");
  const r = daily(bot.id, "TRAVAIL-ATTENTE");
  down = true;
  fireRoutine(routines.byId(r.id)!);
  await until(() => lastRun(r.id)?.status === "error", "the failure");
  await idle(bot.id);
  down = false;
  assert.equal(pendingTry(r.id)?.kind, "retry");
  const { json } = await call("POST", `/bots/${bot.id}/stop`);
  assert.equal(json.report.tries, 1);
  assert.equal(pendingTry(r.id), null);
  const before = done.length;
  await later(RETRY_DELAYS_MS[0] + 10_000);
  await idle(bot.id);
  assert.equal(done.length, before);
  assert.equal(cardsOf(bot.id).at(-1)?.status, "pending", "its card no longer announces a try: it waits for the owner");
});

test("« Continuer » on a run that hit its time limit: the scheduler does not start it again", async () => {
  const bot = await newBot("Continuer");
  const r = daily(bot.id, "TRAVAIL-CONTINUER");
  const runId = runs.start(r.id);
  const job = botQueue.add(bot.id, { kind: "routine", name: r.name, text: r.prompt, runId, thread: 41 })!;
  botQueue.done(job);
  runs.finish(runId, "error", "timed out");
  assert.equal(pendingTry(r.id)?.kind, "retry", "nobody took it over: the scheduler tries again");
  botQueue.done(botQueue.add(bot.id, { kind: "system", text: "la suite", resumeOf: "steps", thread: 41, origin: "user" })!); // loop.ts continueAfterStepLimit
  await later(RETRY_DELAYS_MS[0] + 10_000);
  await idle(bot.id);
  assert.equal(ran("TRAVAIL-CONTINUER"), 0);
  assert.equal(pendingTry(r.id), null);
});

test("a run carried on in a new turn (time limit, stall) is not started again by the scheduler", async () => {
  const bot = await newBot("Suite");
  const r = daily(bot.id, "TRAVAIL-SUITE");
  const runId = runs.start(r.id);
  // What loop.ts leaves when it carries a stalled or timed-out turn on: a continuation that bills to the same run.
  const next = botQueue.add(bot.id, { kind: "system", text: "la suite", resumeOf: "steps", spendScope: `routine:${runId}` })!;
  runs.finish(runId, "error", "stalled");
  assert.equal(pendingTry(r.id), null);
  assert.equal(routines.byId(r.id)!.failures, 0);
  botQueue.done(next);
});

test("a webhook's failed run, which the scheduler cannot replay, keeps the coordinator's quick try", async () => {
  f.resetFailureState(); // the bots of the tests before failed too: that is no outage
  const bot = await newBot("Appel");
  const r = routines.create(bot.id, { name: "Appel", prompt: "TRAVAIL-APPEL", trigger: "webhook" });
  down = true;
  fireRoutine(routines.byId(r.id)!, { order: "CMD-1" }, { outside: true });
  await until(() => lastRun(r.id)?.status === "error", "the failure");
  down = false;
  assert.equal(pendingTry(r.id), null);
  const before = done.length;
  await until(() => done.length > before, "the quick try");
  await idle(bot.id);
  assert.equal(done.length, before + 1);
});

for (const announce of ["thread", "chat"] as const) test(`a call that failed is still tried again when the next one goes through (${announce})`, async () => {
  f.resetFailureState();
  f.setFailureTiming({ retryBaseMs: 900, retryMaxMs: 900 });
  const bot = await newBot(`Suivant ${announce}`);
  const r = routines.create(bot.id, { name: "Commandes", prompt: `SUIVANT-${announce}`, trigger: "webhook" });
  setRoutineOptions(r.id, { announce });
  const before = done.length, orders = () => done.slice(before);
  downFor = "CMD-A";
  for (const order of ["CMD-A", "CMD-B"]) fireRoutine(routines.byId(r.id)!, { order }, { outside: true });
  await until(() => orders().length === 1, "the second order");
  downFor = "";
  await idle(bot.id);
  assert.ok(f.failures.open(bot.id).some((x) => x.status === "auto"), "the first order is not taken for settled");
  await until(() => orders().length === 2, "the first order, tried again");
  await idle(bot.id);
  await until(() => f.failures.open(bot.id).length === 0, "the incident to be settled by its own try");
  assert.match(orders()[1], /This is a new try/);
  f.setFailureTiming({ retryBaseMs: RETRY_MS, retryMaxMs: RETRY_MS * 2 });
});

test("« stop » typed while nothing runs, « Tout arrêter » and a channel's /stop: no planned try is made", async () => {
  f.resetFailureState();
  const bot = await newBot("Arret");
  const r = daily(bot.id, "TRAVAIL-TAPE");
  const fails = async (id: string, payload?: unknown) => { down = true; fireRoutine(routines.byId(id)!, payload, { outside: payload !== undefined }); await until(() => lastRun(id)?.status === "error", "the failure"); await idle(bot.id); down = false; };
  await fails(r.id);
  assert.equal(pendingTry(r.id)?.kind, "retry");
  const before = done.length;
  await call("POST", `/bots/${bot.id}/messages`, { text: "stop" });
  await idle(bot.id);
  assert.equal(pendingTry(r.id), null);
  assert.equal(done.length, before, "taken as Stop, not sent to the model");
  // A call's run: its quick try is the coordinator's.
  f.setFailureTiming({ retryBaseMs: 700, retryMaxMs: 700 });
  const hook = routines.create(bot.id, { name: "Appel", prompt: "TRAVAIL-ARRET", trigger: "webhook" });
  await fails(hook.id, { order: "CMD-1" });
  assert.equal((await call("POST", `/bots/${bot.id}/stop-all`)).json.report.tries, 1);
  assert.equal(cardsOf(bot.id).at(-1)?.status, "pending", "its card waits for the owner");
  await fails(hook.id, { order: "CMD-2" });
  commandAnswer(bots.byId(bot.id)!, "stop");
  await sleep(1000);
  await idle(bot.id);
  assert.equal(done.length, before, "nothing starts again");
  f.setFailureTiming({ retryBaseMs: RETRY_MS, retryMaxMs: RETRY_MS * 2 });
});

test("a new try planned for a message is kept across a restart, and made once", async () => {
  f.resetFailureState();
  const bot = await newBot("Memoire");
  f.setFailureTiming({ retryBaseMs: 1500, retryMaxMs: 1500 });
  down = true;
  await call("POST", `/bots/${bot.id}/messages`, { text: "DEMANDE-CLIENT" });
  await until(() => f.failures.open(bot.id).some((x) => x.status === "auto"), "the planned try");
  await idle(bot.id);
  assert.ok(!JSON.stringify(f.failures.list(bot.id)).includes("DEMANDE-CLIENT"), "what is kept for the try is not shown in the incidents");
  down = false;
  const before = done.length;
  f.resetFailureState(); // what a stopped process loses: its timers
  await sleep(1800);
  assert.equal(done.length, before);
  startScheduler(); // index.ts, at start-up
  await until(() => done.length > before, "the try, after the restart", 200);
  await idle(bot.id);
  await until(() => f.failures.open(bot.id).length === 0, "the incident to be settled");
  f.resetFailureState();
  startScheduler();
  await sleep(300);
  assert.equal(done.length, before + 1, "once");
});

test("an incident left « auto » by the previous version comes back to the owner with its card", async () => {
  const bot = await newBot("Ancien");
  const t = Date.now() - 60_000;
  q.run("INSERT INTO bot_failures (id, user_id, bot_id, class, tool, provider, detail, tried, status, resolved_by, count, retries, generation, seq, thread, first_at, last_at) VALUES ('fail_old', ?, ?, 'provider_down', '', 'script', 'API error 503', ?, 'auto', '', 1, 1, NULL, NULL, 0, ?, ?)",
    bot.userId, bot.id, JSON.stringify([{ action: "provider_wait", at: t, ok: null, note: "script" }]), t, t);
  startScheduler();
  assert.equal(f.failures.byId("fail_old")!.status, "waiting");
  const card = cardsOf(bot.id).at(-1);
  assert.equal(card?.status, "pending");
  assert.ok(card!.remedies.includes("retry"));
});

test("a routine of an account with no AI it may use: told what to do, in its language, and not tried again a few minutes later", async () => {
  const bot = await newBot("Sans IA");
  const r = daily(bot.id, "Bilan sans IA");
  noAi = bot.userId;
  try {
    fireRoutine(routines.byId(r.id)!);
    await until(() => lastRun(r.id)?.status === "error", "the run to fail");
    await idle(bot.id);
  } finally { noAi = ""; }
  assert.equal(pendingTry(r.id), null, "no new try: only the owner can change that");
  const told = q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ?", bot.id).map((x) => x.body).join("\n");
  assert.match(told, /n'a pas encore d'IA/);
  assert.doesNotMatch(told, /This account has no AI model|Je réessaie dans/);
});
