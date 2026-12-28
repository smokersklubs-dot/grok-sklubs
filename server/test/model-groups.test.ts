import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Audit magpie, À faire n° 1, 3, 7, 8: named model groups (in order / taking turns / free first / cheapest first),
// chosen like a model; failover to the next member on a limit, a 5xx or a model gone, never on a refusal or a filter;
// free-plan accounts only ever on free models; « Réponse de X (Y avait atteint sa limite) » in the chat and on the usage
// page with the « Clé utilisée »; the quota gauge per key; a free model without vision gets the picture read for it.
// Everything runs against fake providers and a fake OpenRouter on this machine.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-groups-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.SIGNUP_PER_IP = "100";
process.env.HOSTED_MODE = "1";
process.env.FREE_PLAN_COMPUTER = "personal";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "ga:a1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.FREE_BACKOFF_MS = "5";
process.env.FREE_RETRIES = "0";
process.env.FREE_MODELS = "openrouter/free,google/gemma-4-31b-it:free,nvidia/nemotron-3-ultra-550b-a55b:free";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS", "FREE_DATA_COLLECTION", "IMAGE_READER_MODEL", "FREE_DAILY_REQUESTS_PER_ACCOUNT"]) delete process.env[k];

const SERVER_KEY = "sk-or-v1-server-pool-0123456789abcdefgh";
const OWN_KEY = "sk-or-v1-own-owner-9876543210zyxwvutsr";
const DEAD_KEY = "sk-or-v1-dead-key-000000000000000000";
process.env.OPENROUTER_API_KEY = SERVER_KEY;
const GEMMA = "google/gemma-4-31b-it:free", NEMO = "nvidia/nemotron-3-ultra-550b-a55b:free";

// ── A fake OpenRouter ──
const chats: any[] = [];
let limited = new Set<string>();
const catalog = { data: [
  { id: GEMMA, name: "Gemma (free)", created: 3, context_length: 128000, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"], architecture: { input_modalities: ["text"] } },
  { id: NEMO, name: "Nemotron (free)", created: 2, context_length: 128000, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"], architecture: { input_modalities: ["text", "image"] } },
] };
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url ?? "";
    const auth = String(req.headers.authorization ?? "");
    const json = (status: number, o: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(o));
    if (req.method === "GET" && url.startsWith("/api/v1/models")) return json(200, catalog);
    if (auth === `Bearer ${DEAD_KEY}`) return json(401, { error: { code: 401, message: "No auth" } });
    if (req.method === "GET" && url === "/api/v1/key") {
      if (auth === `Bearer ${OWN_KEY}`) return json(200, { data: { limit: 5, limit_remaining: 3.25, usage: 1.75, free_model_daily_requests: { used: 5, limit: 50, remaining: 45 } } });
      return json(200, { data: { limit: null, limit_remaining: null, usage: 0, free_model_daily_requests: { used: 100, limit: 1000, remaining: 900 } } });
    }
    if (req.method === "POST" && url === "/api/v1/chat/completions") {
      const body = JSON.parse(raw || "{}");
      chats.push(body);
      if (limited.has(body.model)) return json(429, { error: { code: 429, message: "Rate limit exceeded" } });
      const hasImage = JSON.stringify(body.messages).includes("image_url");
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: hasImage ? "Facture n° 42" : `réponse de ${body.model}` } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0 } })}\n\ndata: [DONE]\n\n`);
      return;
    }
    json(404, {});
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const OR_BASE = `http://127.0.0.1:${(fake.address() as { port: number }).port}/api/v1`;
process.env.OPENROUTER_BASE_URL = OR_BASE;
after(() => { fake.close(); });

const { registerProvider, resolveModel, modelAvailable, providersFor, ProviderError } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { rowScope } = await import("../src/store.js");
const { ownerPrices } = await import("../src/usage.js");
const { seal } = await import("../src/auth.js");
const free = await import("../src/freemodels.js");
const groups = await import("../src/modelgroups.js");
const { resetKeyQuota } = await import("../src/keyquota.js");
const { providerKeys } = await import("../src/providerkeys.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

// ── Fake paid providers whose behaviour each test sets ──
type Act = "ok" | "refusal" | number | "filter" | "gone";
const act: Record<string, Act> = {};
const calls: string[] = [];
for (const [id, m] of [["ga", "a1"], ["gb", "b1"], ["gc", "c1"]] as const) {
  registerProvider({
    id, label: id.toUpperCase(), models: [m], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      calls.push(req.model);
      const a = act[req.model] ?? "ok";
      if (a === "filter") throw new ProviderError(`${id} API error 403: {"error":{"code":"content_filter","message":"flagged"}}`, { status: 403, transient: false, code: "content_filter" });
      if (a === "gone") throw new ProviderError(`${id} API error 404: model not found`, { status: 404, transient: false });
      if (typeof a === "number") throw new ProviderError(`${id} API error ${a}: try later`, { status: a, transient: a >= 500 || a === 429 });
      if (a === "refusal") return { content: [], stopReason: "refusal", detail: "declined", model: req.model, usage: { inputTokens: 1, outputTokens: 0, cachedTokens: 0 } };
      req.onText?.(`ok from ${req.model}`);
      return { content: [{ type: "text", text: `ok from ${req.model}` }], stopReason: "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
    },
  });
}
const reset = () => { for (const k of Object.keys(act)) delete act[k]; calls.length = 0; };

const ORIGIN = process.env.PUBLIC_URL!;
function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set && set.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
  };
}
const owner = client(), alice = client();
const ids: Record<string, string> = {};
async function until<T>(probe: () => Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 800; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const text = (r: TurnResult) => r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
const ask = (ref: string, userId = ids.owner) => { const { provider, model } = resolveModel(ref, userId); return provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] }); };

test("setup: the operator and a customer on the free plan", async () => {
  assert.equal((await owner("POST", "/auth/signup", { email: "owner@example.com", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  const a = await alice("POST", "/auth/signup", { email: "alice@example.com", password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
  assert.equal(a.status, 200, a.text);
  ids.owner = (await owner("GET", "/me")).json?.user?.id ?? q.get<{ id: string }>("SELECT id FROM users WHERE email = 'owner@example.com'")!.id;
  ids.alice = a.json.user.id;
  ids.ownerBot = (await owner("GET", "/bots")).json.bots.find((x: any) => x.primary).id;
  ids.aliceBot = (await alice("GET", "/bots")).json.bots.find((x: any) => x.primary).id;
  await free.refreshFreeToolModels();
  // The free models on the server's key answer an account that agreed to them (free-service-consent.test.ts).
  for (const who of [owner, alice]) assert.equal((await who("PUT", "/reliability", { freeServiceAccepted: { OpenRouter: true } })).status, 200);
});

test("only the operator edits groups; bad groups are refused, in the person's language", async () => {
  const put = (who: typeof owner, name: string, b: unknown) => who("PUT", `/model-groups/${name}`, b);
  assert.equal((await put(alice, "mine", { rule: "order", members: ["ga:a1"] })).status, 403);
  assert.equal((await alice("DELETE", "/model-groups/mine")).status, 403);
  const paid = await put(owner, "bad", { rule: "order", members: ["orfree:openrouter/free", "ga:a1"], free: true });
  assert.equal(paid.status, 400);
  assert.match(paid.json.error ?? paid.text, /jamais un modèle payant/);
  assert.equal((await put(owner, "nest", { rule: "order", members: ["group:x"] })).status, 400);
  assert.equal((await put(owner, "Bad Name", { rule: "order", members: ["ga:a1"] })).status, 400);
  assert.equal((await put(owner, "dflt", { rule: "order", members: ["ga:a1"], freeDefault: true })).status, 400, "only a free group may be the free default");
  for (const [name, rule, members] of [["ordre", "order", ["ga:a1", "gb:b1", "gc:c1"]], ["tour", "rotate", ["ga:a1", "gb:b1", "gc:c1"]], ["gratuit-dabord", "free_first", ["ga:a1", "gb:b1"]], ["moins-cher", "cheapest", ["ga:a1", "gc:c1", "gb:b1"]]] as const) {
    const r = await put(owner, name, { rule, members });
    assert.equal(r.status, 200, r.text);
  }
  const g = await put(owner, "gratuit", { rule: "order", members: [`orfree:${GEMMA}`, `orfree:${NEMO}`], free: true, freeDefault: true });
  assert.equal(g.status, 200, g.text);
  assert.equal(g.json.editable, true);
  assert.equal(g.json.groups.length, 5);
});

test("in order: the first member answers; on a 429 the next one does and the turn keeps going, with the line in the chat", async () => {
  reset();
  assert.equal(text(await ask("group:ordre")), "ok from a1");
  reset();
  act.a1 = 429;
  const res = await rowScope.run({ botId: ids.ownerBot, thread: 0 }, () => ask("group:ordre"));
  assert.equal(text(res), "ok from b1");
  assert.deepEqual(calls, ["a1", "b1"]);
  const rows: Row[] = (await owner("GET", `/bots/${ids.ownerBot}/rows?limit=500`)).json.rows;
  const line = rows.find((r) => r.body.kind === "notice" && /^Réponse de .*b1 \(.*a1 avait atteint sa limite\)\.$/.test(r.body.text));
  assert.ok(line, JSON.stringify(rows.map((r) => r.body).filter((b: any) => b.kind === "notice")));
});

test("a 5xx and a model gone (404) move on too; the line says why", async () => {
  reset();
  act.a1 = 503;
  assert.equal(text(await ask("group:ordre")), "ok from b1");
  reset();
  act.a1 = "gone"; act.b1 = 500;
  assert.equal(text(await ask("group:ordre")), "ok from c1");
  assert.deepEqual(calls, ["a1", "b1", "c1"]);
  reset();
  act.a1 = 503; act.b1 = 503; act.c1 = 429;
  await assert.rejects(ask("group:ordre"), (e: Error) => /429/.test(e.message), "every member down: the last error, for the turn's own retry");
});

test("never moves on after a refusal, the content filter or a bad request", async () => {
  reset();
  act.a1 = "refusal";
  const r = await ask("group:ordre");
  assert.equal(r.stopReason, "refusal");
  assert.deepEqual(calls, ["a1"]);
  reset();
  act.a1 = "filter";
  await assert.rejects(ask("group:ordre"), /content_filter/);
  assert.deepEqual(calls, ["a1"]);
  reset();
  act.a1 = 400;
  await assert.rejects(ask("group:ordre"), /400/);
  assert.deepEqual(calls, ["a1"]);
});

test("taking turns: one call each, in a round", async () => {
  reset(); groups.resetGroupRotation();
  for (let i = 0; i < 4; i++) await ask("group:tour");
  assert.deepEqual(calls, ["a1", "b1", "c1", "a1"]);
  reset();
  act.b1 = 429; // b1's turn: it fails, the next one in the round answers
  await ask("group:tour");
  assert.deepEqual(calls, ["b1", "c1"]);
});

test("free first and cheapest first, from usage.ts prices", async () => {
  ownerPrices.set("a1", { input: 10, output: 30, cached: null }, ids.owner);
  ownerPrices.set("b1", { input: 0, output: 0, cached: null }, ids.owner);
  reset();
  await ask("group:gratuit-dabord");
  assert.deepEqual(calls, ["b1"], "the free member first");
  ownerPrices.set("b1", { input: 1, output: 2, cached: null }, ids.owner);
  const g = groups.modelGroups.get("moins-cher")!;
  assert.deepEqual(groups.membersFor(ids.owner, g), ["gb:b1", "ga:a1", "gc:c1"], "cheapest first, unknown price last");
  reset();
  act.b1 = 429;
  await ask("group:moins-cher");
  assert.deepEqual(calls, ["b1", "a1"]);
  assert.equal(groups.memberPrice(`orfree:${GEMMA}`, ids.owner), 0);
});

test("pickers: the operator sees every group; a free-plan account only the free ones, and never a paid member", async () => {
  const om = (await owner("GET", "/models")).json.models;
  assert.ok(om.some((m: any) => m.ref === "group:ordre" && m.provider === "Groupe de modèles"), JSON.stringify(om));
  const am = (await alice("GET", "/models")).json.models;
  assert.ok(am.some((m: any) => m.ref === "group:gratuit"), JSON.stringify(am));
  assert.ok(!am.some((m: any) => m.ref === "group:ordre"), "a paid group is not offered on the free plan");
  assert.equal(modelAvailable("group:ordre", ids.alice), false);
  // A paid group named anyway (an old bot setting): never resolved for this account, which falls back to its free default.
  assert.deepEqual([resolveModel("group:ordre", ids.alice).provider.id, resolveModel("group:ordre", ids.alice).model], ["group", "gratuit"]);
  const list = await alice("GET", "/model-groups");
  assert.equal(list.json.editable, false);
  assert.deepEqual(list.json.groups.map((g: any) => g.name), ["gratuit"]);
  // A paid model slipped into a free group by hand (straight into the database) is skipped for the free plan.
  q.run("UPDATE model_groups SET members = ? WHERE name = 'gratuit'", JSON.stringify(["ga:a1", `orfree:${GEMMA}`, `orfree:${NEMO}`]));
  reset(); chats.length = 0;
  const r = await ask("group:gratuit", ids.alice);
  assert.equal(calls.length, 0, "the paid member is never called for a free-plan account");
  assert.match(text(r), /réponse de google\/gemma/);
  assert.deepEqual(groups.membersFor(ids.alice, groups.modelGroups.get("gratuit")!), [`orfree:${GEMMA}`, `orfree:${NEMO}`]);
  q.run("UPDATE model_groups SET members = ? WHERE name = 'gratuit'", JSON.stringify([`orfree:${GEMMA}`, `orfree:${NEMO}`]));
  assert.equal(providersFor(ids.alice).find((p) => p.id === "group")?.models.join(","), "gratuit");
});

test("the free plan's default: a free account's bot with no model of its own thinks on the default group", async () => {
  const { provider, model } = resolveModel("", ids.alice);
  assert.equal(provider.id, "group");
  assert.equal(model, "gratuit");
  // An explicit free model stays that model.
  assert.equal(resolveModel(`orfree:${NEMO}`, ids.alice).provider.id, "orfree");
});

test("end to end: a free member at its limit, the next one answers; the chat line; the usage page's switch and key", async () => {
  assert.equal((await alice("PATCH", `/bots/${ids.aliceBot}`, { model: "group:gratuit" })).status, 200);
  limited = new Set([GEMMA]); chats.length = 0;
  const before = (await alice("GET", `/bots/${ids.aliceBot}/rows?limit=500`)).json.rows.length;
  assert.equal((await alice("POST", `/bots/${ids.aliceBot}/messages`, { text: "Bonjour" })).status, 200);
  await new Promise((r) => setTimeout(r, 30));
  await until(async () => !(await alice("GET", "/bots")).json.live[ids.aliceBot]?.running, "idle");
  const fresh: Row[] = (await alice("GET", `/bots/${ids.aliceBot}/rows?limit=500`)).json.rows.slice(before);
  assert.ok(fresh.some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes(`réponse de ${NEMO}`)), JSON.stringify(fresh.map((r) => r.body)));
  assert.ok(fresh.some((r) => r.body.kind === "notice" && r.body.text.includes("nemotron") && r.body.text.includes("gemma") && r.body.text.includes("avait atteint sa limite")), JSON.stringify(fresh.map((r) => r.body)));
  assert.ok(chats.every((c) => c.model === GEMMA || c.model === NEMO || c.model === "openrouter/free"), "only free models");
  const u = await alice("GET", "/usage/keys");
  assert.equal(u.status, 200);
  assert.ok(u.json.switches.some((s: any) => s.reason === "limit" && /gemma/.test(s.from) && /nemotron/.test(s.to) && s.group === "gratuit"), JSON.stringify(u.json));
  assert.ok(u.json.rows.some((r: any) => r.model === NEMO && r.key === "@server-free"), JSON.stringify(u.json.rows));
  // The operator's usage page shows nothing of Alice's.
  const o = await owner("GET", "/usage/keys");
  assert.ok(!o.json.switches.some((s: any) => s.botId === ids.aliceBot));
  limited = new Set();
});

test("a free model without vision gets the picture read for it (no error); one with vision gets the picture", async () => {
  chats.length = 0;
  const PNG = Buffer.from("fake-png-bytes-for-groups").toString("base64");
  const run = (m: string) => { const { provider, model } = resolveModel(`orfree:${m}`, ids.alice); return provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text: "Lis ceci" }, { type: "image", mediaType: "image/png", data: PNG }] }] }); };
  const r = await run(GEMMA);
  assert.equal(r.stopReason, "end");
  const toGemma = chats.filter((c) => c.model === GEMMA).at(-1);
  assert.ok(toGemma, "the text-only model was called");
  assert.ok(!JSON.stringify(toGemma.messages).includes("image_url"), "no picture sent to a model that cannot see");
  assert.match(JSON.stringify(toGemma.messages), /Facture n° 42/, "it got the reading");
  chats.length = 0;
  await run(NEMO);
  assert.ok(JSON.stringify(chats.find((c) => c.model === NEMO)?.messages).includes("image_url"), "a free model with vision sees the picture");
});

test("quota gauge per key: credit and free requests read per key, a refused key, the free share; unknown is not 0", async () => {
  const t = Date.now();
  q.run("INSERT INTO user_providers (id, user_id, name, base_url, key_enc, models, preset, images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'openrouter', 1, ?, ?)", "up-orq", ids.owner, "Mon OpenRouter", OR_BASE, seal(OWN_KEY), "[]", t, t);
  q.run("INSERT INTO user_providers (id, user_id, name, base_url, key_enc, models, preset, images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '', 1, ?, ?)", "up-other", ids.owner, "Autre", "https://other.example/v1", seal("sk-other-key-for-tests"), "[]", t + 1, t + 1);
  providerKeys.add(ids.owner, "up-orq", "Travail", DEAD_KEY);
  resetKeyQuota();
  const r = await owner("GET", "/model-quota");
  assert.equal(r.status, 200, r.text);
  const keys = r.json.keys;
  const main = keys.find((k: any) => k.providerId === "up-orq" && k.keyId === "main");
  assert.equal(main.status, "ok");
  assert.deepEqual(main.gauges, [{ kind: "credit_usd", left: 3.25, total: 5 }, { kind: "free_requests", left: 45, total: 50 }]);
  assert.equal(keys.find((k: any) => k.keyName === "Travail").status, "refused");
  const other = keys.find((k: any) => k.providerId === "up-other");
  assert.equal(other.status, "unknown");
  assert.deepEqual(other.gauges, []);
  assert.ok(!r.text.includes(OWN_KEY) && !r.text.includes(DEAD_KEY), "no key value in the answer");
  const a = (await alice("GET", "/model-quota")).json.keys;
  assert.ok(!a.some((k: any) => k.providerId === "up-orq"), "another account's keys are never listed");
  const share = a.find((k: any) => k.keyName === "@server-free");
  assert.equal(share.gauges[0].kind, "free_share");
  assert.equal(share.gauges[0].total, 30);
  assert.ok(share.gauges[0].left < 30, "today's free requests are counted");
});
