import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// What bounds the spending on the service's keys (server/src/hosted.ts): the trial budget holds until a first payment,
// and the calls still running count until they are written to the usage table.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-plan-budget-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", ALLOW_PRIVATE_FETCH: "1", DEFAULT_MODEL: "opscript:op-1",
  // A paid plan is only offered at sign-up when it can be paid (hosted.ts): fictitious sandbox keys, nothing is ever called.
  PADDLE_SUBSCRIPTIONS: "1", PADDLE_ENV: "sandbox", PADDLE_API_KEY: "pdl_sdbx_apikey_fixture", PADDLE_WEBHOOK_SECRET: "fixture-signing-secret",
  PADDLE_CLIENT_TOKEN: "test_fixture", PADDLE_PRODUCT_ID: "pro_00000000000000000000000001", PADDLE_SUBSCRIPTION_PRODUCT_ID: "pro_00000000000000000000000002" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q, db } = await import("../src/db.js");
const hosted = await import("../src/hosted.js");
const { users } = await import("../src/store.js");
const { registerProvider, resolveModel } = await import("../src/llm/index.js");
const { apiProviders } = await import("../src/apimodels.js");
const { ownerPrices, record } = await import("../src/usage.js");
const { idemKeyOf, reserve } = await import("../src/thirdparty.js");
import type { TurnResult } from "../src/llm/types.js";
const { DETECTORS } = await import("../src/sentinel/detectors.js");
const DAY = 86_400_000;
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("owner@example.invalid", "Owner", "fixture-hash");
const actor = { id: owner.id, label: owner.email };
async function signUp(email: string, plan: string): Promise<string> {
  const r = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test" },
    body: JSON.stringify({ email, password: "mot-de-passe-test", locale: "fr", plan, acceptTerms: true }) });
  const j = await r.json() as any;
  assert.equal(r.status, 200, JSON.stringify(j));
  return j.user.id;
}
const spend = (userId: string, usd: number) =>
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, price_status, payer) VALUES (?, '', ?, 'op-1', 0, 0, 0, ?, 'priced', 'operator')", userId, Date.now(), usd);

test("a trial that ended without any payment keeps the trial budget", async () => {
  const uid = await signUp("trial@example.invalid", "included");
  assert.equal(hosted.subscriptions.get(uid)?.status, "trial");
  assert.equal(hosted.budgetEur(uid), 2);
  hosted.subscriptions.update(uid, { trialEndsAt: Date.now() - 1000 });
  hosted.hostedTick();
  const sub = hosted.subscriptions.get(uid)!;
  assert.equal(sub.status, "past_due");
  assert.equal(sub.periodEnd, null, "nothing was ever paid");
  assert.equal(hosted.planBaseEur(uid), 2);
  assert.equal(hosted.budgetEur(uid), 2);
  spend(uid, 2.5); // 2.30 € at the default rate
  assert.equal(hosted.operatorBlock(uid), "budget");
  // The Sentinelle counts the same budget (sentinel/detectors.ts).
  const seen = await DETECTORS.find((d) => d.name === "hosted_budget")!.run({ now: Date.now() } as never);
  assert.equal(seen[0]?.count, 1);
});

test("a late payment after a paid period keeps the plan's budget during the grace, and a payment gives it back", async () => {
  const late = await signUp("late@example.invalid", "included");
  hosted.adminActions.markPaid(actor, late, Date.now() + DAY);
  assert.equal(hosted.budgetEur(late), 20);
  hosted.subscriptions.update(late, { periodEnd: Date.now() - 1000 });
  hosted.hostedTick();
  assert.equal(hosted.subscriptions.get(late)?.status, "past_due");
  assert.equal(hosted.budgetEur(late), 20);
  const uid = users.byEmail("trial@example.invalid")!.id;
  hosted.adminActions.markPaid(actor, uid, Date.now() + 30 * DAY);
  assert.equal(hosted.budgetEur(uid), 20);
  assert.equal(hosted.operatorBlock(uid), null);
  // An account the operator makes active by hand, without a date, has its plan's budget too.
  const given = await signUp("given@example.invalid", "included");
  hosted.adminActions.setStatus(actor, given, "active");
  assert.equal(hosted.budgetEur(given), 20);
});

// ── Calls still running ──
let answer: ((r?: Error) => void)[] = [];
let running = 0, most = 0;
const reply = (model: string, usd = 0): Promise<TurnResult> => new Promise((resolve, reject) => {
  running++; most = Math.max(most, running);
  answer.push((err) => { running--; if (err) reject(err); else resolve({ content: [{ type: "text", text: "ok" }], stopReason: "end", model, usage: { inputTokens: 1000, outputTokens: 1000, cachedTokens: 0, costUsd: usd } }); });
});
registerProvider({ id: "opscript", label: "Operator", models: ["op-1"], available: () => true, runTurn: () => reply("op-1", 0.06) });
ownerPrices.set("op-1", { input: 10, output: 50, cached: 1 }, "test");
const CALL = { system: "", tools: [], effort: "low" as const, messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "x".repeat(4000) }] }] };
/** One call as a turn makes it: through the account's provider, then its usage line, written at once. */
const ask = async (userId: string, model = "opscript:op-1") => {
  const r = resolveModel(model, userId);
  const res = await r.provider.runTurn({ ...CALL, model: r.model });
  record(userId, "", res.model, res.usage);
};
const settle = () => new Promise((r) => setTimeout(r, 20));
const finish = async (err?: Error) => { const all = answer; answer = []; for (const f of all) f(err); await settle(); };
/** An active customer with `leftEur` of a 20 € budget. */
function customerWith(email: string, leftEur: number): string {
  const uid = users.create(email, "Customer", "fixture-hash").id;
  hosted.subscriptions.start(uid, "included");
  hosted.adminActions.markPaid(actor, uid, Date.now() + 30 * DAY);
  spend(uid, (20 - leftEur) / 0.92);
  return uid;
}

test("calls still running count: near the end of the budget, one goes at a time", async () => {
  const uid = customerWith("many@example.invalid", 0.05);
  running = 0; most = 0;
  const all = Array.from({ length: 5 }, () => ask(uid).then(() => "ok", (e: Error) => e.name));
  await settle();
  assert.equal(most, 1, "one call on the service's keys, not five");
  await finish();
  assert.deepEqual((await Promise.all(all)).sort(), ["HostedStopError", "HostedStopError", "HostedStopError", "HostedStopError", "ok"]);
  assert.equal(hosted.operatorBlock(uid), "budget", "the call's own cost is on the usage page before its hold is dropped");
});

test("with budget left, calls run side by side, and what they held is given back when they fail", async () => {
  const uid = customerWith("roomy@example.invalid", 10);
  running = 0; most = 0;
  const first = Array.from({ length: 5 }, () => ask(uid).then(() => "ok", (e: Error) => e.message));
  await settle();
  assert.equal(most, 5);
  assert.ok(hosted.runningUsd(uid) > 0.05, `${hosted.runningUsd(uid)}`);
  await finish(new Error("cut"));
  assert.deepEqual(await Promise.all(first), Array(5).fill("cut"));
  assert.equal(hosted.runningUsd(uid), 0);
  const tight = customerWith("retry@example.invalid", 0.05);
  const failed = ask(tight).then(() => "ok", (e: Error) => e.message);
  await settle(); await finish(new Error("cut"));
  assert.equal(await failed, "cut");
  const again = ask(tight).then(() => "ok", (e: Error) => e.name);
  await settle(); await finish();
  assert.equal(await again, "ok", "a failed call leaves room for the next one");
  // Tools paid on the service's keys see the calls under way too (thirdparty.ts).
  const busy = customerWith("tools@example.invalid", 0.05);
  const under = ask(busy).then(() => "ok", (e: Error) => e.name);
  await settle();
  const tool = { userId: busy, botId: "", tool: "video", provider: "x", maxUsd: 0.001, idemKey: idemKeyOf("", "video", "x", { n: 1 }) };
  assert.equal(reserve(tool).kind, "refused");
  await finish(); await under;
});

test("one bot alone, one call after the other, is never stopped by its own previous call", async () => {
  const uid = customerWith("alone@example.invalid", 0.17); // three calls at 0.0552 €
  const turn = (async () => { for (let i = 0; i < 3; i++) await ask(uid); return "ok"; })().catch((e: Error) => e.name);
  for (let i = 0; i < 3; i++) { await settle(); await finish(); }
  assert.equal(await turn, "ok");
  assert.equal(hosted.runningUsd(uid), 0);
});

test("a customer's own key and the free models are never held", async () => {
  const uid = customerWith("own@example.invalid", 0.05);
  const held: http.ServerResponse[] = [];
  const mine = http.createServer((req, res) => { req.resume(); req.on("end", () => held.push(res)); });
  await new Promise<void>((r) => mine.listen(0, "127.0.0.1", () => r()));
  try {
    const p = apiProviders.create(uid, { name: "Mine", baseUrl: `http://127.0.0.1:${(mine.address() as { port: number }).port}`, key: "sk-own-key-0123456789abcdefghijklmnop",
      models: [{ id: "own-1", input: 1000, output: 1000, cached: null, contextWindow: null }] as never, preset: "", images: false });
    const calls = Array.from({ length: 3 }, () => { const r = resolveModel(`${p.id}:own-1`, uid); return r.provider.runTurn({ ...CALL, model: r.model }); });
    for (let i = 0; i < 200 && held.length < 3; i++) await settle();
    assert.equal(held.length, 3, "side by side, whatever the plan's budget");
    assert.equal(hosted.runningUsd(uid), 0);
    for (const res of held) res.writeHead(200, { "content-type": "text/event-stream" }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }] })}\n\n`);
    assert.equal((await Promise.all(calls)).length, 3);
  } finally { mine.closeAllConnections(); mine.close(); }
});
