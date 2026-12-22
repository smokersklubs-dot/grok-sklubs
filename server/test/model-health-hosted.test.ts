import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Hosted mode: a call the plan stops is not a model out of order. An account with no model of its own is told to connect
// one, a suspended account is told so, a used budget or free share is named as such; a key just saved is seen at once.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-health-hosted-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "opx:op-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { apiProviders } = await import("../src/apimodels.js");
const { HostedStopError } = await import("../src/hosted.js");
const { FreeQuotaError } = await import("../src/freemodels.js");
const { checkModel, cachedHealth, classify } = await import("../src/modelhealth.js");
const { users } = await import("../src/store.js");
const { LOCALES } = await import("../src/clientshared/locales.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

let release: (() => void) | null = null;
let hold = false;
registerProvider({ id: "opx", label: "Service", models: ["op-1"], available: () => true, async runTurn(req: TurnRequest): Promise<TurnResult> { if (hold) await new Promise<void>((r) => { release = r; }); return { content: [{ type: "text", text: "OK" }], stopReason: "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; } });

const signup = async (email: string, locale = "fr") => {
  const r = await api.request("/auth/signup", { method: "POST", body: JSON.stringify({ name: "Test", email, password: "example-only-Pass123", locale, acceptTerms: true, terms: true }), headers: { "content-type": "application/json", origin: "https://bots.example.test", host: "bots.example.test" } });
  assert.ok(r.status < 300, await r.clone().text());
  return users.byId(((await r.json()) as { user: { id: string } }).user.id)!;
};
const provider = (userId: string) => apiProviders.create(userId, { name: "Mine", baseUrl: "https://models.example.test/v1", key: "sk-example-only", models: [{ id: "m-1" }], preset: "", images: false } as Parameters<typeof apiProviders.create>[1]);
await signup("owner@example.com");

test("an account with no budget and no key of its own: « connect a model », never « the model is not answering »", async () => {
  q.run("UPDATE plans SET ai_budget_eur = 0 WHERE id = 'free'");
  const user = await signup("nokey@example.com");
  const h = await checkModel(user, "opx:op-1");
  assert.deepEqual([h.status, h.fix], ["none", "models"]);
  assert.deepEqual([classify(new HostedStopError("byok", user.id), "fr").status, classify(new HostedStopError("byok", user.id), "fr").fix], ["none", "models"]);
});

test("suspended, budget used up, free share used up: each is said for what it is, with the page that fixes it", async () => {
  const user = await signup("stops@example.com");
  const s = classify(new HostedStopError("suspended", user.id), "fr");
  assert.deepEqual([s.status, s.fix, s.stop], ["down", "subscription", true]);
  assert.match(s.reason!, /suspendu/);
  const f = classify(new FreeQuotaError(user.id, false), "fr");
  assert.deepEqual([f.status, f.fix, f.stop], ["no_credit", "models", true]);
  assert.match(f.reason!, /part gratuite/);
  q.run("UPDATE plans SET ai_budget_eur = 5 WHERE id = 'free'");
  const b = classify(new HostedStopError("budget", user.id), "fr");
  assert.deepEqual([b.status, b.fix, b.stop], ["no_credit", "subscription", true]);
  assert.match(b.reason!, /budget/i);
});

test("the fallback words are translated in every language", () => {
  for (const locale of LOCALES) {
    const silent = classify(new Error("socket closed"), locale).reason!, coded = classify(new Error("API error 500"), locale).reason!;
    if (locale !== "en") assert.doesNotMatch(silent, /no readable answer/, locale);
    if (locale !== "en" && locale !== "es") assert.doesNotMatch(coded, /\berror 500/, locale); // the same word in Spanish
    assert.match(coded, /500/, locale);
  }
});

test("a key saved, changed or removed: this account's results are forgotten, the others' are kept; a check under way does not bring the old one back", async () => {
  const a = await signup("a@example.com"), b = await signup("b@example.com");
  await checkModel(a, "opx:op-1"); await checkModel(b, "opx:op-1");
  assert.ok(cachedHealth(a.id, "opx:op-1") && cachedHealth(b.id, "opx:op-1"));
  const p = provider(a.id);
  assert.equal(cachedHealth(a.id, "opx:op-1"), null, "created");
  assert.ok(cachedHealth(b.id, "opx:op-1"), "another account keeps its own");
  await checkModel(a, "opx:op-1");
  apiProviders.update(a.id, p.id, { key: "sk-example-other" });
  assert.equal(cachedHealth(a.id, "opx:op-1"), null, "changed");
  hold = true;
  const old = checkModel(a, "opx:op-1");
  await new Promise((r) => setTimeout(r, 20));
  hold = false;
  apiProviders.remove(a.id, p.id);
  release!(); await old;
  assert.equal(cachedHealth(a.id, "opx:op-1"), null, "removed while a check was under way");
});
