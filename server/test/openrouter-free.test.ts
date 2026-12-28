import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Launch with free accounts (freemodels.ts, openrouteroauth.ts) against a fake OpenRouter on this machine — nothing goes
// to the real openrouter.ai:
// - a free-plan account's bots run on the Free Models Router (`openrouter/free`) with the SERVER's key, never on a paid
//   model (even a paid id asked for, even in a configured list), tools kept, tool-less free models left out of tool turns;
// - the shared pool: a per-account daily cap and the pool's remaining (GET /key) stop with the « part gratuite » card,
//   in the person's language, with the connect button — never a paid fallback; a 429 is retried with backoff, then the card;
// - « Se connecter avec OpenRouter » (OAuth PKCE): happy path, state mismatch, another session, expired local state,
//   expired code, wrong verifier; the key sealed and never in an answer or a log; the account's own quota afterwards.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-orfree-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.SIGNUP_PER_IP = "100";
process.env.HOSTED_MODE = "1";
process.env.FREE_PLAN_COMPUTER = "personal";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "opx:op-1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.FREE_DAILY_REQUESTS_PER_ACCOUNT = "4";
process.env.FREE_BACKOFF_MS = "5";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS", "FREE_MODELS", "FREE_DATA_COLLECTION"]) delete process.env[k];

const SERVER_KEY = "sk-or-v1-server-pool-0123456789abcdefgh";
const OWN_KEY = "sk-or-v1-own-alice-9876543210zyxwvutsr";
process.env.OPENROUTER_API_KEY = SERVER_KEY;

// Everything the server prints, to check no key ever shows in a log.
const printed: string[] = [];
for (const m of ["log", "error", "warn", "info"] as const) {
  const orig = console[m].bind(console);
  console[m] = (...a: unknown[]) => { printed.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === "string" ? x : JSON.stringify(x))).join(" ")); orig(...a); };
}

const b64url = (b: Buffer) => b.toString("base64url");
const chats: { auth: string; body: any }[] = [];
const exchanges: any[] = [];
let mode: "ok" | "429" | "429-once" | "badtool" = "ok";
let poolRemaining = 900;
/** code → { challenge, expired } (what openrouter.ai would remember from the /auth page). */
const codes = new Map<string, { challenge: string; expired?: boolean }>();
const catalog = { data: [
  { id: "google/gemma-4-31b-it:free", name: "Gemma (free)", created: 3, context_length: 128000, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"] },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", name: "Nemotron (free)", created: 2, context_length: 128000, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"] },
  { id: "notools/tiny:free", name: "No tools", pricing: { prompt: "0", completion: "0" }, supported_parameters: [] },
  { id: "bad/price:free", name: "Priced", pricing: { prompt: "0.000003", completion: "0" }, supported_parameters: ["tools"] },
  { id: "anthropic/claude-sonnet-5.5", name: "Claude", created: 1, context_length: 1000000, pricing: { prompt: "0.000003", completion: "0.000015" }, supported_parameters: ["tools"] },
] };
const sse = (res: http.ServerResponse, events: unknown[]) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`);
  res.end("data: [DONE]\n\n");
};
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url ?? "";
    const auth = String(req.headers.authorization ?? "");
    const json = (status: number, o: unknown, h: Record<string, string> = {}) => res.writeHead(status, { "content-type": "application/json", ...h }).end(JSON.stringify(o));
    if (req.method === "GET" && url.startsWith("/api/v1/models")) return json(200, catalog);
    if (req.method === "POST" && url === "/api/v1/auth/keys") {
      const b = JSON.parse(raw || "{}");
      exchanges.push(b);
      const c = codes.get(b.code);
      if (!c || c.expired) return json(400, { error: { code: 400, message: "Invalid or expired code" } });
      if (b.code_challenge_method !== "S256" || b64url(createHash("sha256").update(String(b.code_verifier)).digest()) !== c.challenge) return json(403, { error: { code: 403, message: "Invalid code_verifier" } });
      codes.delete(b.code);
      return json(200, { key: OWN_KEY, user_id: "user_fake" });
    }
    if (auth !== `Bearer ${SERVER_KEY}` && auth !== `Bearer ${OWN_KEY}`) return json(401, { error: { code: 401, message: "No auth" } });
    if (req.method === "GET" && url === "/api/v1/key") {
      if (auth === `Bearer ${OWN_KEY}`) return json(200, { data: { label: "Sklubot", limit: 5, limit_remaining: 3.25, usage: 1.75, is_free_tier: false, free_model_daily_requests: { used: 5, limit: 50, remaining: 45 } } });
      return json(200, { data: { label: "server", limit: null, limit_remaining: null, usage: 0, is_free_tier: false, free_model_daily_requests: { used: 1000 - poolRemaining, limit: 1000, remaining: poolRemaining } } });
    }
    if (req.method === "POST" && url === "/api/v1/chat/completions") {
      const body = JSON.parse(raw || "{}");
      chats.push({ auth, body });
      if (mode === "429" || mode === "429-once") {
        if (mode === "429-once") mode = "ok";
        return json(429, { error: { code: 429, message: "Rate limit exceeded", metadata: { error_type: "rate_limit_exceeded" } } }, { "retry-after": "0" });
      }
      if (mode === "badtool") {
        // A free model's sloppy tool call: a trailing comma in its arguments (the JSON repair, llm/jsonrepair.ts, fixes it).
        return sse(res, [
          { model: "google/gemma-4-31b-it:free", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "note_it", arguments: '{"text": "hello",}' } }] } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
          { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0 } },
        ]);
      }
      return sse(res, [
        { model: "google/gemma-4-31b-it:free", choices: [{ index: 0, delta: { content: auth === `Bearer ${OWN_KEY}` ? "réponse gratuite (ton compte)" : "réponse gratuite" } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0 } },
      ]);
    }
    json(404, {});
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${(fake.address() as { port: number }).port}/api/v1`;
after(() => { fake.close(); });

const { registerProvider, resolveModel } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const free = await import("../src/freemodels.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

let opCalls = 0;
registerProvider({
  id: "opx", label: "Operator", models: ["op-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> { opCalls++; return { content: [{ type: "text", text: "op" }], stopReason: "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; },
});

const ORIGIN = process.env.PUBLIC_URL!;
function client() {
  let cookie = "";
  const call = async (method: string, url: string, body?: unknown, extra: Record<string, string> = {}) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set && set.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  return Object.assign(call, { cookie: () => cookie });
}
const owner = client();
const alice = client();
const bob = client();
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 800; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const rowsOf = async (who: ReturnType<typeof client>, botId: string): Promise<Row[]> => (await who("GET", `/bots/${botId}/rows?limit=500`)).json.rows;
const idle = (who: ReturnType<typeof client>, botId: string) => until(async () => !(await who("GET", "/bots")).json.live[botId]?.running, "idle");
const say = async (who: ReturnType<typeof client>, botId: string, text: string): Promise<Row[]> => {
  const before = (await rowsOf(who, botId)).length;
  assert.equal((await who("POST", `/bots/${botId}/messages`, { text })).status, 200);
  await new Promise((r) => setTimeout(r, 30));
  await idle(who, botId);
  return (await rowsOf(who, botId)).slice(before);
};
const freeCard = (rows: Row[]) => rows.find((r) => r.body.kind === "notice" && r.body.action?.kind === "plan" && r.body.action.reason === "free");
const ids: Record<string, string> = {};

test("setup: the owner (operator) and two customers on the free plan", async () => {
  assert.equal((await owner("POST", "/auth/signup", { email: "owner@example.com", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  const a = await alice("POST", "/auth/signup", { email: "alice@example.com", password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
  assert.equal(a.status, 200, a.text);
  const b = await bob("POST", "/auth/signup", { email: "bob@example.com", password: "mot-de-passe-test", locale: "en", acceptTerms: true });
  assert.equal(b.status, 200, b.text);
  ids.alice = a.json.user.id; ids.bob = b.json.user.id;
  ids.aliceBot = (await alice("GET", "/bots")).json.bots.find((x: any) => x.primary).id;
  ids.bobBot = (await bob("GET", "/bots")).json.bots.find((x: any) => x.primary).id;
});

test("before the account agrees, nothing goes to the free models on the server's key: the message is kept, then goes out", async () => {
  chats.length = 0;
  const kept = await say(alice, ids.aliceBot, "Premier message");
  const card = kept.find((r) => r.body.kind === "notice")?.body as any;
  assert.match(card.text, /OpenRouter/); assert.match(card.text, /peut garder tes messages et les réutiliser/);
  assert.deepEqual([card.action.reason, card.action.freeServices], ["no_ai", ["OpenRouter"]]);
  assert.equal(chats.length, 0); assert.equal(opCalls, 0);
  const st = (await alice("GET", "/openrouter/status")).json.shared;
  assert.deepEqual([st.eligible, st.accepted], [true, false]);
  assert.ok((await alice("GET", "/models")).json.models.filter((m: any) => m.ref.startsWith("orfree:")).every((m: any) => m.unavailable));
  for (const who of [alice, bob]) assert.equal((await who("PUT", "/reliability", { freeServiceAccepted: { OpenRouter: true } })).status, 200);
  await until(async () => (await rowsOf(alice, ids.aliceBot)).some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("réponse gratuite")), "the kept message answered");
  await idle(alice, ids.aliceBot);
  assert.equal((await alice("GET", "/openrouter/status")).json.shared.accepted, true);
  free.resetFreeUsage();
});

test("the model health check (onboarding, chat header) spends no free request of the shared pool", async () => {
  chats.length = 0;
  const h = await alice("GET", `/bots/${ids.aliceBot}/model-health?fresh=1`);
  assert.equal(h.status, 200, h.text);
  assert.equal(h.json.health.status, "ok", JSON.stringify(h.json));
  assert.equal(chats.length, 0, "no chat call for a health check");
  assert.equal(free.usedToday(ids.alice), 0);
});

test("a free account's bot thinks on openrouter/free with the server's key (tools kept), never on the operator's paid model", async () => {
  chats.length = 0;
  const fresh = await say(alice, ids.aliceBot, "Bonjour");
  assert.ok(fresh.some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("réponse gratuite")), JSON.stringify(fresh.map((r) => r.body)));
  assert.equal(opCalls, 0, "the operator's paid model is never called for a free account");
  assert.ok(chats.length >= 1);
  for (const c of chats) {
    assert.equal(c.auth, `Bearer ${SERVER_KEY}`);
    assert.equal(c.body.model, "openrouter/free");
    assert.equal(c.body.models, undefined, "the router alone: no fallback list");
  }
  assert.ok(chats.some((c) => Array.isArray(c.body.tools) && c.body.tools.length > 0), "bots keep their tools on the free router");
  const refs = (await alice("GET", "/models")).json.models.filter((m: any) => m.ref.startsWith("orfree:"));
  assert.deepEqual(refs.map((m: any) => m.ref), ["orfree:openrouter/free", "orfree:google/gemma-4-31b-it:free", "orfree:nvidia/nemotron-3-ultra-550b-a55b:free"]);
  assert.ok(refs.every((m: any) => m.free));
});

test("never a paid model: a paid id asked for, or slipped into FREE_MODELS, is replaced; tool-less free models skip tool turns", async () => {
  const tools = [{ name: "note_it", description: "Note a text.", inputSchema: { type: "object" as const, properties: { text: { type: "string" } }, required: ["text"] } }];
  const turn = (model: string, withTools = true) => {
    const { provider, model: m } = resolveModel(model, ids.bob);
    assert.equal(provider.id, "orfree");
    return provider.runTurn({ model: m, system: "s", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }], tools: withTools ? tools : [], effort: "low" });
  };
  chats.length = 0;
  await turn("orfree:anthropic/claude-sonnet-5.5");
  assert.equal(chats.at(-1)!.body.model, "openrouter/free", "a paid id becomes the free router");
  await turn("orfree:nvidia/nemotron-3-ultra-550b-a55b:free");
  assert.equal(chats.at(-1)!.body.model, "nvidia/nemotron-3-ultra-550b-a55b:free");
  assert.equal(chats.at(-1)!.body.models, undefined);
  free.resetFreeUsage();
  process.env.FREE_MODELS = "google/gemma-4-31b-it:free, anthropic/claude-sonnet-5.5, notools/tiny:free, nvidia/nemotron-3-ultra-550b-a55b:free";
  try {
    assert.deepEqual(free.freeModelIds(), ["google/gemma-4-31b-it:free", "notools/tiny:free", "nvidia/nemotron-3-ultra-550b-a55b:free"], "only ':free' ids are kept");
    await free.refreshFreeToolModels();
    await turn("orfree:notools/tiny:free");
    const b = chats.at(-1)!.body;
    assert.notEqual(b.model, "notools/tiny:free", "a free model without tools is not used for a tool turn");
    assert.ok(/:free$/.test(b.model) || b.model === "openrouter/free");
    for (const m of b.models ?? []) assert.ok(/:free$/.test(m) && m !== "notools/tiny:free", `only free, tool-capable models in the list: ${m}`);
    await turn("orfree:notools/tiny:free", false);
    assert.equal(chats.at(-1)!.body.model, "notools/tiny:free", "without tools it may answer");
    for (const c of chats) {
      assert.ok(c.body.model === "openrouter/free" || /:free$/.test(c.body.model), `free only: ${c.body.model}`);
      for (const m of c.body.models ?? []) assert.ok(/:free$/.test(m));
    }
  } finally { delete process.env.FREE_MODELS; }
  // A free model's malformed tool call: the existing JSON repair applies.
  mode = "badtool";
  const r = await turn("orfree:openrouter/free");
  mode = "ok";
  const call = r.content.find((x) => x.type === "tool_use");
  assert.ok(call && call.type === "tool_use");
  assert.deepEqual(call.input, { text: "hello" });
  free.resetFreeUsage();
});

test("the per-account daily cap: the « part gratuite » card in the person's language, with the connect button; no paid fallback", async () => {
  free.resetFreeUsage();
  let card: Row | undefined;
  let rounds = 0;
  for (; rounds < 8 && !card; rounds++) {
    const fresh = await say(alice, ids.aliceBot, `message ${rounds}`);
    card = freeCard(fresh);
  }
  assert.ok(card, "the card came");
  assert.ok(card!.body.kind === "notice" && /Ta part gratuite du jour est utilisée/.test(card!.body.text) && /connecte ton propre compte OpenRouter/.test(card!.body.text), JSON.stringify(card!.body));
  assert.equal(q.get<{ n: number }>("SELECT n FROM free_requests WHERE user_id = ?", ids.alice)?.n, 4, "the cap counts the calls");
  const sent = chats.length;
  const again = await say(alice, ids.aliceBot, "encore");
  assert.ok(freeCard(again), "still the card");
  assert.equal(chats.length, sent, "nothing sent past the cap");
  assert.equal(opCalls, 0, "never a paid fallback");
  // The other account has its own share; its card is in English.
  const b = await say(bob, ids.bobBot, "hello");
  assert.ok(b.some((r) => r.body.kind === "message" && r.body.role === "assistant"), "bob still has his share");
  const status = (await alice("GET", "/openrouter/status")).json;
  assert.equal(status.connected, false);
  assert.equal(status.shared.usedToday, 4);
  assert.equal(status.shared.cap, 4);
  assert.equal(status.shared.available, false);
});

test("the shared pool's remaining (GET /key) stops everyone fairly before OpenRouter refuses", async () => {
  poolRemaining = 0;
  await free.refreshFreePool();
  const sent = chats.length;
  const b = await say(bob, ids.bobBot, "pool?");
  const card = freeCard(b);
  assert.ok(card && card.body.kind === "notice" && /Your free share for today is used up/.test(card.body.text), JSON.stringify(b.map((r) => r.body)));
  assert.equal(chats.length, sent, "nothing sent when the pool is empty");
  poolRemaining = 900;
  await free.refreshFreePool();
});

test("429: retried with backoff, then the same card when it persists", async () => {
  free.resetFreeUsage();
  mode = "429-once";
  let sent = chats.length;
  const ok = await say(bob, ids.bobBot, "retry once");
  assert.ok(ok.some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("réponse gratuite")), JSON.stringify(ok.map((r) => r.body)));
  assert.ok(chats.length - sent >= 2, "tried again after the 429");
  mode = "429";
  sent = chats.length;
  const ko = await say(bob, ids.bobBot, "retry forever");
  assert.ok(freeCard(ko), JSON.stringify(ko.map((r) => r.body)));
  assert.ok(chats.length - sent >= 2 && chats.length - sent <= 4, `a few tries, not a storm (${chats.length - sent})`);
  assert.equal(opCalls, 0);
  mode = "ok";
  free.resetFreeUsage();
});

const startFlow = async (who: ReturnType<typeof client>) => {
  const r = await who("POST", "/openrouter/oauth/start", {});
  assert.equal(r.status, 200, r.text);
  const u = new URL(r.json.url);
  return { u, state: u.searchParams.get("state")!, challenge: u.searchParams.get("code_challenge")! };
};
const callback = (who: ReturnType<typeof client>, qs: string) => who("GET", `/openrouter/oauth/callback?${qs}`);

test("« Se connecter avec OpenRouter »: the documented PKCE redirect, nothing secret in it", async () => {
  const { u, state, challenge } = await startFlow(alice);
  assert.equal(u.origin + u.pathname, "https://openrouter.ai/auth");
  assert.equal(u.searchParams.get("callback_url"), "https://bots.example.test/api/openrouter/oauth/callback");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("key_label"), "Sklubot");
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.match(state, /^[A-Za-z0-9_-]{20,}$/);
  assert.equal([...u.searchParams.keys()].some((k) => /verifier/i.test(k)), false);
  const row = q.get<{ verifier_enc: string }>("SELECT verifier_enc FROM openrouter_oauth WHERE state = ?", state)!;
  assert.ok(row && !/^[A-Za-z0-9_-]{43}$/.test(row.verifier_enc), "the verifier is sealed on the server");
});

test("OAuth refusals: state mismatch, another session, expired request, expired code, wrong verifier — no key saved", async () => {
  exchanges.length = 0;
  // Unknown state: refused before anything is sent to OpenRouter.
  const bad = await callback(alice, "code=whatever&state=not-a-state");
  assert.equal(bad.status, 400);
  assert.equal(exchanges.length, 0);
  // Alice's request finished in Bob's browser: refused, and the request is spent.
  let f = await startFlow(alice);
  codes.set("code-bob", { challenge: f.challenge });
  assert.equal((await callback(bob, `code=code-bob&state=${f.state}`)).status, 400);
  assert.equal((await callback(alice, `code=code-bob&state=${f.state}`)).status, 400, "single use");
  assert.equal(exchanges.length, 0);
  // Older than 10 minutes.
  f = await startFlow(alice);
  q.run("UPDATE openrouter_oauth SET expires_at = ? WHERE state = ?", Date.now() - 1, f.state);
  codes.set("code-late", { challenge: f.challenge });
  assert.equal((await callback(alice, `code=code-late&state=${f.state}`)).status, 400);
  assert.equal(exchanges.length, 0);
  // The code expired on OpenRouter's side (400).
  f = await startFlow(alice);
  codes.set("code-exp", { challenge: f.challenge, expired: true });
  const exp = await callback(alice, `code=code-exp&state=${f.state}`);
  assert.equal(exp.status, 400);
  assert.match(exp.text, /expiré|recommence/i);
  // A code made for another challenge: OpenRouter refuses our verifier (403).
  f = await startFlow(alice);
  codes.set("code-wrong", { challenge: b64url(createHash("sha256").update("someone-else").digest()) });
  assert.equal((await callback(alice, `code=code-wrong&state=${f.state}`)).status, 400);
  assert.equal(exchanges.length, 2);
  for (const e of exchanges) assert.equal(e.code_challenge_method, "S256");
  // The person said no on OpenRouter (no code).
  f = await startFlow(alice);
  assert.equal((await callback(alice, `state=${f.state}`)).status, 400);
  assert.equal((await alice("GET", "/openrouter")).json.provider, null, "no key saved");
});

test("OAuth happy path: the key is sealed (never sent back), the bots use the person's own free quota, status and disconnect", async () => {
  const f = await startFlow(alice);
  codes.set("code-ok", { challenge: f.challenge });
  const done = await callback(alice, `code=code-ok&state=${f.state}`);
  assert.equal(done.status, 200, done.text);
  assert.match(done.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.ok(!done.text.includes(OWN_KEY));
  const or = await alice("GET", "/openrouter");
  assert.equal(or.json.provider.hasKey, true);
  assert.ok(or.json.provider.models.some((m: any) => m.id === "openrouter/free"), "the free router is among its models");
  assert.ok(!q.all<{ key_enc: string }>("SELECT key_enc FROM user_providers").some((r) => r.key_enc.includes(OWN_KEY)), "sealed at rest");
  // The cap was reached on the shared pool; with her own account Alice goes on, on her own quota.
  chats.length = 0;
  const fresh = await say(alice, ids.aliceBot, "avec mon compte");
  assert.ok(fresh.some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("ton compte")), JSON.stringify(fresh.map((r) => r.body)));
  assert.ok(chats.length >= 1 && chats.every((c) => c.auth === `Bearer ${OWN_KEY}` && c.body.model === "openrouter/free"));
  const st = await alice("GET", "/openrouter/status");
  assert.equal(st.json.connected, true);
  assert.deepEqual(st.json.own.freeRequests, { used: 5, limit: 50, remaining: 45 });
  assert.equal(st.json.own.creditUsd, 3.25);
  assert.equal(st.json.links.credits, "https://openrouter.ai/settings/credits");
  for (const r of [st, or, await alice("GET", "/api-providers"), await alice("GET", "/models")]) assert.ok(!r.text.includes(OWN_KEY) && !r.text.includes(SERVER_KEY));
  // Bob sees nothing of it.
  assert.equal((await bob("GET", "/openrouter")).json.provider, null);
  assert.equal((await bob("GET", "/openrouter/status")).json.connected, false);
  // Disconnect: the key is forgotten here; the answer says where to revoke it on openrouter.ai.
  const gone = await alice("DELETE", "/openrouter");
  assert.equal(gone.status, 200, gone.text);
  assert.match(gone.json.revokeUrl, /^https:\/\/openrouter\.ai\/keys\/[0-9a-f]{64}$/);
  assert.equal((await alice("GET", "/openrouter")).json.provider, null);
  assert.equal((await alice("GET", "/openrouter/status")).json.connected, false);
});

test("no key in a log, an audit line or an answer", () => {
  const all = printed.join("\n");
  for (const k of [SERVER_KEY, OWN_KEY]) {
    assert.ok(!all.includes(k), "never printed");
    assert.ok(!q.all<{ text: string }>("SELECT text FROM audit").some((r) => r.text.includes(k)), "never in the audit");
  }
});
