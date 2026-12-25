import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import { Hono } from "hono";
import { ChatInputError, checkConversation, finalAnswer, readReply, SYSTEM_PROMPT } from "../src/contabo-chat.js";
import { chatConfig, registerContaboChatRoutes } from "../src/contabo-chat-routes.js";
import { readContaboPilotConfig } from "../src/contabo-pilot.js";

// Real Hono routes against a loopback fake of the private gateway. Synthetic texts only.
type Env = { Variables: { user: { id: string } } };
const OPERATOR = "fixture-operator";
const TOKEN = "contabo-chat-fixture-token-not-a-real-secret";
const MODEL = "qwen4-35b-a3b";
const BASE = "/api/qualification/contabo/chat";

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}
const reply = (content: string, finish = "stop") => ({
  model: MODEL, choices: [{ index: 0, finish_reason: finish, message: { role: "assistant", content } }],
  usage: { prompt_tokens: 30, completion_tokens: 12 }, timings: { predicted_per_second: 2.5 },
});

async function fixture(t: TestContext, opts: { operator?: string; owner?: string | null; methodFor?: (query: string) => string } = {}) {
  const bodies: unknown[] = [];
  let chat = (res: ServerResponse) => json(res, 200, reply("Bonjour !"));
  const server = createServer((req, res) => {
    void (async () => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { error: "unauthorized" });
      if (req.url === "/v1/models") return json(res, 200, { data: [{ id: MODEL }] });
      if (req.url === "/v1/chat/completions") { bodies.push(JSON.parse(body)); return chat(res); }
      json(res, 404, {});
    })().catch(() => res.destroy());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); });
  const port = (server.address() as { port: number }).port;
  const env = { CONTABO_PILOT_ENABLED: "1", CONTABO_PILOT_OPERATOR_ID: opts.operator ?? OPERATOR, CONTABO_PILOT_TOKEN: TOKEN, CONTABO_PILOT_PORT: String(port) };
  let user: { id: string } | null = { id: OPERATOR };
  const app = new Hono<Env>();
  const api = new Hono<Env>();
  api.use("*", async (c, next) => { if (user) c.set("user", user); await next(); });
  registerContaboChatRoutes(api, () => env, () => (opts.owner === undefined ? null : opts.owner), opts.methodFor);
  app.route("/api", api);
  const post = (body: unknown) => app.request(BASE + "/reply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { app, bodies, post, setChat: (fn: typeof chat) => { chat = fn; }, setUser: (u: typeof user) => { user = u; } };
}

test("method retrieval only sees a validated final request from the authorized operator", async (t) => {
  const calls: string[] = [];
  const f = await fixture(t, { methodFor(query) { calls.push(query); return "FIXTURE_INSTRUCTION"; } });
  const conversation = { messages: [
    { role: "user", content: "previous" }, { role: "assistant", content: "prior answer" }, { role: "user", content: "  my task  " },
  ] };
  f.setUser(null);
  assert.equal((await f.post(conversation)).status, 401);
  f.setUser({ id: "another-operator" });
  assert.equal((await f.post(conversation)).status, 403);
  f.setUser({ id: OPERATOR });
  assert.equal((await f.post({ messages: [] })).status, 400);
  assert.deepEqual(calls, []);
  assert.equal(f.bodies.length, 0);
  assert.equal((await f.post(conversation)).status, 200);
  assert.deepEqual(calls, ["my task"]);
  const sent = f.bodies[0] as { messages: { role: string; content: string }[] };
  assert.equal(sent.messages[0].role, "system");
  assert.match(sent.messages[0].content, /FIXTURE_INSTRUCTION$/);
  assert.equal(sent.messages.at(-1)?.content, "my task");
});

test("a conversation is checked: alternating turns, user first and last, bounded", () => {
  const ok = checkConversation({ messages: [{ role: "user", content: " Salut " }, { role: "assistant", content: "Bonjour" }, { role: "user", content: "Ça va ?" }] });
  assert.deepEqual(ok.map((m) => m.content), ["Salut", "Bonjour", "Ça va ?"]);
  const bad = [
    {}, { messages: [] }, { messages: [{ role: "assistant", content: "x" }] },
    { messages: [{ role: "user", content: "x" }, { role: "assistant", content: "y" }] },
    { messages: [{ role: "system", content: "x" }] }, { messages: [{ role: "user", content: "  " }] },
    { messages: [{ role: "user", content: "x", extra: 1 }] }, { messages: [{ role: "user", content: "a\u0000b" }] },
    { messages: [{ role: "user", content: "x" }], model: "other" },
  ];
  for (const b of bad) assert.throws(() => checkConversation(b), (e: unknown) => e instanceof ChatInputError && e.message === "invalid_conversation");
  assert.throws(() => checkConversation({ messages: [{ role: "user", content: "x".repeat(8001) }] }), /conversation_too_long/);
  const long = Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" }));
  assert.throws(() => checkConversation({ messages: long }), /conversation_too_long/);
});

test("the answer keeps the final text only and reports truncation and speed", () => {
  assert.equal(finalAnswer("<think>calcul</think>\n42"), "42");
  assert.equal(finalAnswer("<think>pas fini"), "");
  assert.equal(finalAnswer("<|channel|>thought\ncalcul interne<channel|>42"), "42");
  assert.equal(finalAnswer("<|start|>assistant<|channel|>analysis<|message|>calcul<|end|><|start|>assistant<|channel|>final<|message|>42"), "42");
  const r = readReply(reply("Réponse", "length"), MODEL, 1200);
  assert.deepEqual([r.answer, r.truncated, r.completionTokens, r.tokensPerSecond, r.elapsedMs], ["Réponse", true, 12, 2.5, 1200]);
  assert.throws(() => readReply({ ...reply("x"), model: "autre" }, MODEL, 1));
  const tool = reply("x");
  (tool.choices[0].message as Record<string, unknown>).tool_calls = [{ id: "1" }];
  assert.throws(() => readReply(tool, MODEL, 1));
  assert.throws(() => readReply(reply("x", "tool_calls"), MODEL, 1));
});

test("the gateway host is a bare private name or loopback, never a URL", () => {
  const env = { CONTABO_PILOT_TOKEN: TOKEN };
  assert.equal(readContaboPilotConfig(env).host, "127.0.0.1");
  assert.equal(readContaboPilotConfig({ ...env, CONTABO_PILOT_HOST: "qwen-gateway" }).host, "qwen-gateway");
  for (const host of ["http://x", "x.example.com", "10.0.0.1", "", "UPPER", "a b"]) {
    assert.throws(() => readContaboPilotConfig({ ...env, CONTABO_PILOT_HOST: host }), /pilot_configuration_invalid/);
  }
  assert.equal(chatConfig(env).config.timeoutMs, 900_000);
  assert.equal(chatConfig(env).maxTokens, 2048);
  assert.throws(() => chatConfig({ ...env, CONTABO_CHAT_MAX_TOKENS: "4096" }), /pilot_configuration_invalid/);
});

test("the operator sends a conversation and gets Qwen's answer; only the fixed system message is added", async (t) => {
  const f = await fixture(t);
  const r = await f.post({ messages: [{ role: "user", content: "Dis bonjour" }] });
  assert.equal(r.status, 200);
  const j = await r.json() as Record<string, unknown>;
  assert.equal(j.outcome, "answered");
  assert.equal(j.answer, "Bonjour !");
  assert.equal(j.model, MODEL);
  const sent = f.bodies[0] as { messages: unknown[]; stream: boolean; tools?: unknown; max_tokens: number };
  assert.deepEqual(sent.messages, [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: "Dis bonjour" }]);
  assert.equal(sent.stream, false);
  assert.equal(sent.tools, undefined);
  assert.equal(sent.max_tokens, 2048);
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("busy, unavailable and refused gateways become clear codes", async (t) => {
  const f = await fixture(t);
  const one = { messages: [{ role: "user", content: "Question" }] };
  f.setChat((res) => json(res, 429, { error: "pilot busy" }));
  let r = await f.post(one);
  assert.deepEqual([r.status, ((await r.json()) as { code: string }).code], [429, "gateway_busy"]);
  f.setChat((res) => json(res, 503, { error: "engine unavailable" }));
  r = await f.post(one);
  assert.deepEqual([r.status, ((await r.json()) as { code: string }).code], [503, "gateway_unavailable"]);
  r = await f.post({ messages: [{ role: "user", content: "" }] });
  assert.deepEqual([r.status, ((await r.json()) as { code: string }).code], [400, "invalid_conversation"]);
  const state = await f.app.request(BASE + "/state");
  assert.deepEqual(await state.json(), { state: "ready", model: MODEL, modes: ["fast", "think", "deep"], via: "gateway" });
});

test("only the configured operator (or the instance's owner when so set) reaches the page", async (t) => {
  const f = await fixture(t);
  f.setUser({ id: "someone-else" });
  assert.equal((await f.app.request(BASE)).status, 403);
  assert.equal((await f.post({ messages: [{ role: "user", content: "x" }] })).status, 403);
  f.setUser(null);
  assert.equal((await f.app.request(BASE + "/state")).status, 401);
  const owner = await fixture(t, { operator: "server-owner", owner: "first-account" });
  owner.setUser({ id: "first-account" });
  const page = await owner.app.request(BASE);
  assert.equal(page.status, 200);
  const csp = page.headers.get("content-security-policy") ?? "";
  assert.match(csp, /script-src 'nonce-[^']+'/);
  assert.doesNotMatch(csp, /unsafe-inline'[^;]*script/);
  owner.setUser({ id: "second-account" });
  assert.equal((await owner.app.request(BASE)).status, 403);
  const none = await fixture(t, { operator: "server-owner", owner: null });
  assert.equal((await none.app.request(BASE)).status, 403);
});
