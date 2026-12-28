import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The external free services (Kilo without a key, OpenRouter's free models on the server's key) may keep and reuse what
// they receive (freeservice.ts): nothing is sent to them before the account has agreed, whether they would answer as the
// automatic backup of a model that fails, or for an account that has no key of its own. Such an account gets a clear
// card (connect a key, or agree), the model chosen and the backups chosen keep working, and the agreement can be taken back.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-free-consent-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.SIGNUP_PER_IP = "100";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "opx:op-1";
process.env.RETRY_BASE_MS = "5";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
process.env.FREELLMAPI_ENABLED = "1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "XAI_API_KEY", "OPENAI_API_KEY", "DEMO_MODE"]) delete process.env[k];

const { registerProvider, setUserProviderSource, modelAvailable, ProviderError } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { _setFreeLlmFetch, freeLlmProviderFor } = await import("../src/freellmapi.js");
const { apiProviders } = await import("../src/apimodels.js");
const { modelChain } = await import("../src/agent/reliability.js");
const { setFailureTiming } = await import("../src/agent/failures.js");
const { q } = await import("../src/db.js");
const { settings } = await import("../src/store.js");
const { resetRests } = await import("../src/agent/primaryrest.js");
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

setFailureTiming({ retryBaseMs: 10, retryMaxMs: 20, breakerOpenMs: 60_000 });
const KILO = "up-freellmapi:kilo-auto/free";

/** Everything that would have left for the external free service. */
const sentOut: string[] = [];
_setFreeLlmFetch(async (_url, init) => {
  sentOut.push(String(init.body));
  const answer = { choices: [{ index: 0, delta: { role: "assistant", content: "free answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } };
  return new Response(`data: ${JSON.stringify(answer)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
});
after(() => _setFreeLlmFetch(null));

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const model = (id: string, name: string, run: (req: TurnRequest) => string): LlmProvider => ({
  id, label: name, models: ["m"], available: () => true,
  async runTurn(req): Promise<TurnResult> { const text = run(req); req.onText?.(text); return { content: [{ type: "text", text }], stopReason: "end", model: "m", usage }; },
});
let opCalls = 0;
registerProvider({ ...model("opx", "Operator", () => { opCalls++; return "operator"; }), models: ["op-1"] });
// A customer's own models: one that may be down, one that works.
let ownDown = false, ownConnected = true;
const ownRef = () => `${own.id}:m`, secondRef = () => `${second.id}:m`;
let own = model("up-own", "Own", () => { if (ownDown) throw new ProviderError("Service Unavailable", { status: 503, transient: false }); return "own answer"; });
let second = model("up-second", "Second", () => "second answer");

const ORIGIN = process.env.PUBLIC_URL!;
function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    return { status: res.status, json: JSON.parse(text) as any, text };
  };
}
type Client = ReturnType<typeof client>;
const owner = client(), payer = client(), byok = client(), free = client();
const ids: Record<string, string> = {};
const botOf: Record<string, string> = {};
const rowsOf = async (who: Client, botId: string): Promise<Row[]> => (await who("GET", `/bots/${botId}/rows?limit=500`)).json.rows;
async function say(who: Client, botId: string, text: string): Promise<Row[]> {
  const before = (await rowsOf(who, botId)).length;
  assert.equal((await who("POST", `/bots/${botId}/messages`, { text })).status, 200);
  await new Promise((r) => setTimeout(r, 40));
  for (let i = 0; i < 600; i++) {
    if (!(await who("GET", "/bots")).json.live[botId]?.running) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  return (await rowsOf(who, botId)).slice(before);
}
const said = (rows: Row[]) => rows.flatMap((r) => (r.body.kind === "message" && r.body.role === "assistant" ? [r.body.text] : []));
const planCard = (rows: Row[]) => rows.map((r) => r.body).find((b): b is Extract<Row["body"], { kind: "notice" }> => b.kind === "notice" && b.action?.kind === "plan");
const accept = (who: Client, yes: boolean) => who("PUT", "/reliability", { freeServiceAccepted: { Kilo: yes } });

test("setup: an owner, two « own key » customers and one on the free plan", async () => {
  assert.equal((await owner("POST", "/auth/signup", { email: "owner@example.com", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  for (const [name, who, plan] of [["payer", payer, "byok"], ["byok", byok, "byok"], ["free", free, "free"]] as const) {
    const r = await who("POST", "/auth/signup", { email: `${name}@example.com`, password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
    assert.equal(r.status, 200, r.text);
    ids[name] = r.json.user.id;
    assert.equal((await owner("PUT", `/admin/customers/${ids[name]}/plan`, { planId: plan })).status, 200);
    botOf[name] = (await who("GET", "/bots")).json.bots.find((b: any) => b.primary).id;
  }
  const saved = (name: string) => apiProviders.create(ids.payer, { name, baseUrl: "https://api.example.com/v1", key: "fake", preset: "", images: false, models: [{ id: "m", contextWindow: null, input: null, output: null, cached: null }] }).id;
  own = { ...own, id: saved("Own") }; second = { ...second, id: saved("Second") };
  // The account's own providers as apimodels.ts gives them: two scripted ones, then the free service.
  setUserProviderSource((id) => { const service = freeLlmProviderFor(id); return [...(id === ids.payer && ownConnected ? [own, second] : []), ...(service ? [service] : [])]; });
});

test("a customer's own model that fails: nothing goes to the external free service, the failure is told", async () => {
  await payer("PATCH", `/bots/${botOf.payer}`, { model: ownRef() });
  assert.deepEqual(said(await say(payer, botOf.payer, "Bonjour")), ["own answer"], "the chosen model answers as before");
  ownDown = true; resetRests();
  const rows = await say(payer, botOf.payer, "Mon contrat confidentiel");
  assert.deepEqual(sentOut, [], "no conversation left for a service nobody agreed to");
  assert.deepEqual(said(rows), []);
  assert.ok(rows.length > 1, "the person is told the model does not answer");
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: null, userId: ids.payer }), [ownRef()]);
  assert.deepEqual((await payer("GET", "/reliability")).json.freeDefaults, []);
});

test("a backup the person chose is still used", async () => {
  await payer("PATCH", `/bots/${botOf.payer}`, { fallbackModels: [secondRef()] });
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: [secondRef()], userId: ids.payer }), [ownRef(), secondRef()]);
  assert.ok(said(await say(payer, botOf.payer, "Toujours là ?")).includes("second answer"));
  assert.deepEqual(sentOut, []);
  await payer("PATCH", `/bots/${botOf.payer}`, { fallbackModels: null });
});

test("a key taken away, a new account without a key, a free account: a clear card with both ways forward, nothing sent", async () => {
  ownConnected = false; resetRests();
  for (const [name, who] of [["payer", payer], ["byok", byok], ["free", free]] as const) {
    sentOut.length = 0;
    const rows = await say(who, botOf[name], "Bonjour, voici mon adresse");
    assert.deepEqual(sentOut, [], name);
    assert.deepEqual(said(rows), [], name);
    const card = planCard(rows);
    assert.ok(card, `${name}: never mute ${JSON.stringify(rows.map((r) => r.body))}`);
    assert.match(card.text, /Réglages/, "says where to connect a key");
    assert.match(card.text, /Kilo/, "names the service");
    if (name !== "free") assert.match(card.text, /gardé ton message/, "the message is kept for later");
    assert.match(card.text, /peut garder/); assert.match(card.text, /réutiliser/);
    assert.deepEqual((card.action as { freeServices?: string[] }).freeServices, ["Kilo"], "with the button to agree");
  }
  assert.equal(opCalls, 0, "and never the operator's keys");
});

test("a bot already set on the free service waits for the agreement too, and the pickers say so", async () => {
  await byok("PATCH", `/bots/${botOf.byok}`, { model: KILO });
  const card = planCard(await say(byok, botOf.byok, "Tu es là ?"));
  assert.ok(card);
  assert.deepEqual(sentOut, []);
  assert.equal(modelAvailable(KILO, ids.byok), false);
  const listed = (await byok("GET", "/models")).json.models.find((m: any) => m.ref === KILO);
  assert.equal(listed.unavailable, true);
  assert.match(listed.note, /accord/i);
  const health = (await byok("GET", `/bots/${botOf.byok}/model-health?fresh=1`)).json.health;
  assert.equal(health.status, "none", "the check before the first message says it as well");
  assert.equal(health.fix, "models");
});

test("the agreement is explicit, dated, per account, and opens both paths", async () => {
  for (const wrong of [true, { Kilo: "yes" }, { Elsewhere: true }]) assert.equal((await byok("PUT", "/reliability", { freeServiceAccepted: wrong })).status, 400);
  const r = await accept(byok, true);
  assert.equal(r.status, 200, r.text);
  assert.ok(Date.now() - r.json.freeServicesAccepted.Kilo < 60_000);
  assert.deepEqual(r.json.freeServices, ["Kilo"]);
  // The messages kept meanwhile go out by themselves, each answered; then the bot answers as usual.
  const answers = async () => said(await rowsOf(byok, botOf.byok)).length;
  for (let i = 0; i < 400 && (await answers()) < 2; i++) await new Promise((r) => setTimeout(r, 25));
  assert.equal(await answers(), 2);
  assert.deepEqual(said(await say(byok, botOf.byok, "Et maintenant ?")), ["free answer"]);
  assert.equal(sentOut.length > 0, true);
  assert.ok(q.get("SELECT 1 AS x FROM audit WHERE user_id = ? AND text LIKE '%free service%'", ids.byok), "written in the account's log");
  // Another setting saved later keeps the agreement; another account has none.
  await byok("PUT", "/reliability", { maxRetries: 0 });
  assert.deepEqual((await byok("GET", "/reliability")).json.freeServicesAccepted, r.json.freeServicesAccepted);
  assert.deepEqual((await free("GET", "/reliability")).json.freeServicesAccepted, {});
  // The automatic backup of a model that fails, once agreed; the switch still turns it off.
  ownConnected = true; sentOut.length = 0;
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: null, userId: ids.payer }), [ownRef()]);
  await accept(payer, true);
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: null, userId: ids.payer }), [ownRef(), KILO]);
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: [], userId: ids.payer }), [ownRef()], "a bot set to « no backup » keeps none");
  await payer("PUT", "/reliability", { freeRelay: false });
  assert.deepEqual(modelChain({ model: ownRef(), fallbackModels: null, userId: ids.payer }), [ownRef()]);
  await payer("PUT", "/reliability", { freeRelay: true });
});

test("the owner's private model is never continued elsewhere unless a backup was chosen", () => {
  assert.deepEqual(modelChain({ model: "qwenprive:qwen", fallbackModels: null, userId: ids.payer }), ["qwenprive:qwen"]);
});

test("taking the agreement back stops it at once", async () => {
  assert.deepEqual((await accept(byok, false)).json.freeServicesAccepted, {});
  sentOut.length = 0;
  assert.ok(planCard(await say(byok, botOf.byok, "Encore ?")));
  assert.deepEqual(sentOut, []);
  assert.deepEqual(settings.reliability(ids.byok).freeServicesAccepted, {});
});

test("the card is written in every language of the app", async () => {
  const { freeServiceTexts } = await import("../src/freeservice.js");
  const { LOCALES } = await import("../src/clientshared/locales.js");
  for (const l of LOCALES) for (const [k, v] of Object.entries(freeServiceTexts[l] ?? {})) assert.ok(v.trim(), `${l} ${k}`);
  for (const l of LOCALES) assert.ok(freeServiceTexts[l], l);
});
