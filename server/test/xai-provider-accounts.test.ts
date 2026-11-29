import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TurnRequest } from "../src/llm/types.js";

// Exercise the actual saved-provider routing and hosted gate, with a fixture at the transport boundary.
// No listener, production credentials, DNS lookup or paid request is needed.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-xai-accounts-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "1";
process.env.XAI_API_MODE = "responses";
delete process.env.ALLOW_PRIVATE_FETCH;

const { apiProviders } = await import("../src/apimodels.js");
const { XaiResponsesProvider } = await import("../src/llm/xai-responses.js");
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { listProviders, modelAvailable, resolveModel } = await import("../src/llm/index.js");
const { nativeRoute } = await import("../src/nativesearch.js");
const { users, bots } = await import("../src/store.js");
const { subscriptions, operatorBlock, spentEur } = await import("../src/hosted.js");
const { providerKeys, keyOrder, currentKey, withKeyRing } = await import("../src/providerkeys.js");
const { record } = await import("../src/usage.js");
const { q } = await import("../src/db.js");

const owner = users.create("owner-xai@example.test", "Owner", "hash");
const alice = users.create("alice-xai@example.test", "Alice", "hash");
const bob = users.create("bob-xai@example.test", "Bob", "hash");
const model = { id: "grok-4.7", contextWindow: 500_000, input: null, output: null, cached: null };
const save = (userId: string, name: string, baseUrl = "https://api.x.ai/v1") => apiProviders.create(userId, {
  name, baseUrl, key: `fixture-key-${name}`, models: [model], preset: "", images: true,
});
const own = save(alice.id, "Alice-xAI");
const other = save(bob.id, "Bob-xAI");
const ownRef = `${own.id}:${model.id}`;
const request: TurnRequest = { model: model.id, system: "Be helpful.", effort: "high", messages: [{ role: "user", content: [{ type: "text", text: "Bonjour" }] }], tools: [], webSearch: true };
const fixture = () => new Response(`data: ${JSON.stringify({ type: "response.completed", response: {
  status: "completed", model: model.id, output: [{ type: "message", content: [{ type: "output_text", text: "Réponse." }] }],
  usage: { input_tokens: 20, output_tokens: 5, input_tokens_details: { cached_tokens: 10 }, cost_in_usd_ticks: 50_000_000 },
} })}\n\n`, { headers: { "content-type": "text/event-stream" } });

test("saved official xAI providers select Responses, keep owner boundaries and still support own-key native search", () => {
  const p = apiProviders.providersOf(alice.id).find((x) => x.id === own.id);
  assert.ok(p instanceof XaiResponsesProvider);
  assert.ok(listProviders().find((x) => x.id === "xai") instanceof XaiResponsesProvider);
  assert.ok(modelAvailable(ownRef, alice.id));
  assert.equal(modelAvailable(ownRef, bob.id), false);
  assert.equal(apiProviders.get(bob.id, own.id), null);
  assert.ok(!apiProviders.providersOf(alice.id).some((x) => x.id === other.id));
  const route = nativeRoute({ userId: alice.id, model: ownRef });
  assert.equal(route?.provider, p);
  assert.equal(route?.kind, "responses");
  assert.equal(route?.provider.baseUrl, "https://api.x.ai/v1");
  assert.equal(typeof route?.provider.postOwn, "function");
  assert.equal(nativeRoute({ userId: bob.id, model: ownRef }), null);
  const publicView = JSON.stringify(apiProviders.list(alice.id));
  assert.ok(!publicView.includes("fixture-key"));
  assert.equal(apiProviders.get(alice.id, own.id)?.hasKey, true);
  const stored = q.get<{ key_enc: string }>("SELECT key_enc FROM user_providers WHERE id = ?", own.id)!;
  assert.notEqual(stored.key_enc, "fixture-key-Alice-xAI");

  const regional = save(alice.id, "Regional", "https://us.api.x.ai/v1");
  assert.ok(apiProviders.providersOf(alice.id).find((x) => x.id === regional.id) instanceof XaiResponsesProvider);
  const proxy = save(alice.id, "Proxy", "https://proxy.example.test/v1");
  const proxyProvider = apiProviders.providersOf(alice.id).find((x) => x.id === proxy.id);
  assert.ok(proxyProvider instanceof OpenAiCompatProvider && !(proxyProvider instanceof XaiResponsesProvider));
});

test("native xAI retains hosted payer tagging and stops an operator-paid request before transport when budget is zero", async () => {
  const bot = bots.create(alice.id, { name: "xAI account test", model: ownRef });
  subscriptions.ensure(alice.id);
  assert.equal(operatorBlock(alice.id), "budget");
  const p = apiProviders.providersOf(alice.id).find((x) => x.id === own.id) as InstanceType<typeof XaiResponsesProvider>;
  let ownCalls = 0;
  p.postOwn = async (endpoint, body) => {
    ownCalls++;
    assert.equal(endpoint, "responses");
    assert.ok((body as { tools: { type: string }[] }).tools.some((t) => t.type === "web_search"));
    return fixture();
  };
  const turn = await resolveModel(ownRef, alice.id).provider.runTurn(request);
  assert.equal(ownCalls, 1, "the user's own key remains usable with no service budget");
  assert.equal(turn.usage.via, own.id);
  assert.equal(turn.usage.costUsd, 0.005);
  record(alice.id, bot.id, model.id, turn.usage);
  const line = q.get<{ payer: string; cost_usd: number; price_status: string }>("SELECT payer, cost_usd, price_status FROM usage WHERE user_id = ? ORDER BY rowid DESC LIMIT 1", alice.id)!;
  assert.deepEqual({ ...line }, { payer: "own", cost_usd: 0.005, price_status: "reported" });
  assert.equal(spentEur(alice.id), 0);

  const lent = save(owner.id, "Lent-xAI");
  apiProviders.setLent(owner.id, lent.id, true);
  let operatorCalls = 0;
  const operator = apiProviders.providersOf(owner.id).find((x) => x.id === lent.id) as InstanceType<typeof XaiResponsesProvider>;
  operator.postOwn = async () => { operatorCalls++; return fixture(); };
  const lentRef = `${lent.id}:${model.id}`;
  assert.ok(modelAvailable(lentRef, alice.id));
  assert.equal(nativeRoute({ userId: alice.id, model: lentRef }), null, "a separate native-search request may not bypass the operator budget");
  await assert.rejects(resolveModel(lentRef, alice.id).provider.runTurn(request), (e: Error) => e.name === "HostedStopError");
  assert.equal(operatorCalls, 0);
});

test("the existing key ring rotates native Responses on a refused key and never returns key values in public views", async () => {
  const saved = save(alice.id, "Rotation");
  const extra = providerKeys.add(alice.id, saved.id, "Backup", "fixture-backup-key");
  const row = q.get<{ key_enc: string }>("SELECT key_enc FROM user_providers WHERE id = ?", saved.id)!;
  const ring = { id: saved.id, userId: alice.id, mainKeyEnc: row.key_enc };
  const auths: string[] = [];
  const p = new XaiResponsesProvider({ id: saved.id, label: saved.name, baseUrl: saved.baseUrl, apiKeyEnv: "", models: [model.id],
    apiKey: () => currentKey() ?? keyOrder(ring)[0]?.value ?? null,
    fetch: async (url, init) => {
      assert.equal(url, "https://api.x.ai/v1/responses");
      const auth = new Headers(init.headers).get("authorization")!; auths.push(auth);
      return auth === "Bearer fixture-backup-key" ? fixture() : Response.json({ error: { message: "Key refused" } }, { status: 401 });
    },
  });
  withKeyRing(p, ring);
  const turn = await p.runTurn(request);
  assert.equal(turn.stopReason, "end");
  assert.deepEqual(auths, ["Bearer fixture-key-Rotation", "Bearer fixture-backup-key"]);
  const views = providerKeys.list(alice.id, saved.id, true);
  assert.equal(views.find((x) => x.id === "main")?.resting, true);
  assert.equal(views.find((x) => x.id === extra.id)?.name, "Backup");
  assert.ok(!JSON.stringify(views).includes("fixture-"));
  assert.throws(() => providerKeys.add(bob.id, saved.id, "Forbidden", "other-fixture-key"), /does not exist/);
});
