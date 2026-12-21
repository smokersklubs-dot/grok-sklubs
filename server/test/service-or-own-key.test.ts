import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Hosted mode: a search or an embeddings call says whose key it ran on, like any model call — the customer's own key
// never eats the plan's budget, and a provider lent by the operator does (nativesearch.ts, agent/semantic.ts).
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-whose-key-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test" });
for (const k of ["OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "BRAVE_API_KEY"]) delete process.env[k];

const { q, db } = await import("../src/db.js");
await import("../src/routes.js");
const hosted = await import("../src/hosted.js");
const { apiProviders } = await import("../src/apimodels.js");
const { userProvidersOf } = await import("../src/llm/index.js");
const { nativeRoute, nativeSearch } = await import("../src/nativesearch.js");
const { semanticRank } = await import("../src/agent/semantic.js");
const { memoryPrefs } = await import("../src/agent/memoryprefs.js");
const { bots, memories, users } = await import("../src/store.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("owner@example.invalid", "Owner", "fixture-hash");
const OPENAI = { name: "OpenAI", baseUrl: "https://api.openai.com/v1", key: "sk-test-0123456789abcdefghijklmnop", models: [{ id: "gpt-test", input: 1, output: 1, cached: null, contextWindow: null }] as never, preset: "", images: false };
let n = 0;
function customer() {
  const u = users.create(`customer${++n}@example.invalid`, `Customer ${n}`, "fixture-hash");
  hosted.subscriptions.start(u.id, "included");
  hosted.subscriptions.update(u.id, { status: "active" });
  return u.id;
}
const payers = (userId: string) => q.all<{ payer: string; model: string }>("SELECT payer, model FROM usage WHERE user_id = ? ORDER BY id", userId).map((r) => `${r.model}: ${r.payer}`);
/** The account's provider with its network calls answered here. */
function answered(userId: string, id: string) {
  const p = userProvidersOf(userId).find((x) => x.id === id) as unknown as { postOwn: unknown; embed: unknown };
  const seen = { embeds: 0 };
  p.postOwn = async () => new Response(JSON.stringify({ output: [{ type: "web_search_call", action: { sources: [{ url: "https://example.org/a", title: "A" }] } }], usage: { input_tokens: 1000, output_tokens: 100 } }), { status: 200, headers: { "content-type": "application/json" } });
  p.embed = async (_m: string, input: string[]) => { seen.embeds++; return { vectors: input.map(() => [1, 0]), inputTokens: 500 }; };
  return seen;
}
function withNote(userId: string, model: string) {
  const bot = bots.create(userId, { name: "Milo", autonomy: "auto", model });
  memories.add(bot.id, "The office opens at nine.");
  memoryPrefs.setSemantic(userId, true);
  return bot;
}

test("the web search of a bot's own provider is paid by the customer's key", async () => {
  const uid = customer(), p = apiProviders.create(uid, OPENAI);
  answered(uid, p.id);
  const bot = bots.create(uid, { name: "Milo", autonomy: "auto", model: `${p.id}:gpt-test` });
  assert.ok(nativeRoute(bot));
  assert.equal((await nativeSearch(bot, "news")).length, 1);
  assert.deepEqual(payers(uid), ["gpt-test: own"]);
  assert.equal(hosted.spentEur(uid), 0);
});

test("a provider lent by the operator is never used for that search", () => {
  const lent = apiProviders.create(owner.id, OPENAI);
  apiProviders.setLent(owner.id, lent.id, true);
  const uid = customer();
  assert.ok(userProvidersOf(uid).some((x) => x.id === lent.id), "lent to this customer");
  assert.equal(nativeRoute({ userId: uid, model: `${lent.id}:gpt-test` }), null);
});

test("memory by meaning: own key counted as own, lent provider counted for the service and stopped with the budget", async () => {
  const lent = apiProviders.list(owner.id)[0];
  const mine = customer(), p = apiProviders.create(mine, OPENAI);
  answered(mine, p.id);
  const a = withNote(mine, `${p.id}:gpt-test`);
  assert.equal((await semanticRank(a, "opening hours", memories.usable(a.id, 10))).length, 1);
  assert.deepEqual(payers(mine), ["text-embedding-3-small: own", "text-embedding-3-small: own"], "the notes, then the question");
  assert.equal(hosted.spentEur(mine), 0);

  const other = customer(), seen = answered(other, lent.id);
  const b = withNote(other, `${lent.id}:gpt-test`);
  assert.equal((await semanticRank(b, "opening hours", memories.usable(b.id, 10))).length, 1);
  assert.deepEqual(payers(other), ["text-embedding-3-small: operator", "text-embedding-3-small: operator"]);
  const before = seen.embeds;
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, price_status, payer) VALUES (?, '', ?, 'x', 0, 0, 0, 100, 'priced', 'operator')", other, Date.now());
  assert.equal(hosted.operatorBlock(other), "budget");
  assert.deepEqual(await semanticRank(b, "opening hours", memories.usable(b.id, 10)), [], "the words alone answer");
  assert.equal(seen.embeds, before, "no call once the budget is spent");
});
