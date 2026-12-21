import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// What bounds the spending on the service's keys (server/src/hosted.ts): the trial budget holds until a first payment,
// and the calls still running count until they are written to the usage table.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-plan-budget-"));
Object.assign(process.env, { DATA_DIR: dir, SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", DEFAULT_MODEL: "opscript:op-1" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q, db } = await import("../src/db.js");
const hosted = await import("../src/hosted.js");
const { users } = await import("../src/store.js");
const { DETECTORS } = await import("../src/sentinel/detectors.js");
const DAY = 86_400_000;
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("owner@example.invalid", "Owner", "fixture-hash");
const actor = { id: owner.id, label: owner.email };
async function signUp(email: string, plan: string): Promise<string> {
  const r = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test" },
    body: JSON.stringify({ email, password: "password123", locale: "fr", plan, acceptTerms: true }) });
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
