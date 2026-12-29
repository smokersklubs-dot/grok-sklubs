import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A server that offers two external free services (OpenRouter on its own key, and Kilo): agreeing to one, by its name,
// opens no other (freeservice.ts). And an account that connected a model of its own is answered by it, instead of being
// told to connect one while the free service still waits for an agreement (llm/index.ts).
const DATA = mkdtempSync(path.join(tmpdir(), "sklubot-free-by-name-"));
process.env.DATA_DIR = DATA;
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1",
  EMAIL_VERIFICATION: "0", SIGNUP_PER_IP: "100", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", DEFAULT_MODEL: "opx:op-1",
  RETRY_BASE_MS: "5", FIRST_REPLY_RESCUE_SEC: "0", STALL_NOTICE_MIN: "0", FREELLMAPI_ENABLED: "1", OPENROUTER_API_KEY: "fake-shared-key",
});
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "XAI_API_KEY", "OPENAI_API_KEY", "DEMO_MODE"]) delete process.env[k];

const { registerProvider, resolveModel, defaultModelRef } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { apiProviders } = await import("../src/apimodels.js");
const { modelChain } = await import("../src/agent/reliability.js");
const { noBrain } = await import("../src/agent/heldfirst.js");
const { freeServiceOffer } = await import("../src/freeservice.js");
import type { LlmProvider } from "../src/llm/types.js";
after(() => rmSync(DATA, { recursive: true, force: true }));

const KILO = "up-freellmapi:kilo-auto/free", SHARED = "orfree:openrouter/free";
registerProvider({ id: "opx", label: "Operator", models: ["op-1"], available: () => true, runTurn: async () => { throw new Error("not called here"); } } satisfies LlmProvider);

const ORIGIN = process.env.PUBLIC_URL!;
function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json()) as any };
  };
}
const owner = client(), one = client(), two = client(), three = client();
const ids: Record<string, string> = {};
const chain = (userId: string, model = "") => modelChain({ model, fallbackModels: null, userId });
const answers = (userId: string) => { const { provider, model } = resolveModel(defaultModelRef(), userId); return `${provider.id}:${model}`; };

test("setup: an owner and three accounts on the free plan", async () => {
  assert.equal((await owner("POST", "/auth/signup", { email: "owner@example.com", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  for (const [name, who] of [["one", one], ["two", two], ["three", three]] as const) {
    const r = await who("POST", "/auth/signup", { email: `${name}@example.com`, password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
    ids[name] = r.json.user.id;
    assert.equal((await owner("PUT", `/admin/customers/${ids[name]}/plan`, { planId: "free" })).status, 200);
  }
  assert.deepEqual((await one("GET", "/reliability")).json.freeServices.sort(), ["Kilo", "OpenRouter"]);
  assert.deepEqual(freeServiceOffer(ids.one)?.names.sort(), ["Kilo", "OpenRouter"], "a card that names both offers both");
});

test("agreeing to one external free service opens no other", async () => {
  const r = await one("PUT", "/reliability", { freeServiceAccepted: { OpenRouter: true } });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json.freeServicesAccepted), ["OpenRouter"]);
  assert.equal(answers(ids.one), SHARED);
  for (const model of ["", SHARED]) assert.ok(!chain(ids.one, model).includes(KILO), "a service the person never read the name of is no backup");
  assert.deepEqual(r.json.freeDefaults, [SHARED]);
  assert.equal(noBrain({ model: KILO, userId: ids.one }), true, "a bot set on the other one still waits");
  const offer = freeServiceOffer(ids.one)!;
  assert.deepEqual(offer.names, ["Kilo"]);
  assert.ok(!offer.text.includes("OpenRouter"), "only what is still to be agreed to is named");
  // The second one by its own name; taking one back leaves the other.
  await one("PUT", "/reliability", { freeServiceAccepted: { Kilo: true } });
  assert.ok(chain(ids.one, SHARED).includes(KILO));
  assert.equal(freeServiceOffer(ids.one), null);
  assert.deepEqual(Object.keys((await one("PUT", "/reliability", { freeServiceAccepted: { OpenRouter: false } })).json.freeServicesAccepted), ["Kilo"]);
});

test("the service agreed to answers, even when another one still waits", async () => {
  await two("PUT", "/reliability", { freeServiceAccepted: { Kilo: true } });
  assert.equal(answers(ids.two), KILO);
  assert.equal(noBrain({ model: "", userId: ids.two }), false);
});

test("an account that connected its own model is answered by it, not told to connect one", async () => {
  assert.equal(noBrain({ model: "", userId: ids.three }), true, "nothing of its own yet, nothing agreed to");
  const own = apiProviders.create(ids.three, { name: "Own", baseUrl: "https://api.example.com/v1", key: "fake", preset: "", images: false, models: [{ id: "m", contextWindow: null, input: null, output: null, cached: null }] }).id;
  assert.equal(answers(ids.three), `${own}:m`);
  assert.equal(noBrain({ model: "", userId: ids.three }), false);
  // Once the free service is agreed to, the free plan answers with it, as before.
  await three("PUT", "/reliability", { freeServiceAccepted: { OpenRouter: true } });
  assert.equal(answers(ids.three), SHARED);
});
