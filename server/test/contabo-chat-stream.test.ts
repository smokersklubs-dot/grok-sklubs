import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { renderMarkdown } from "../src/contabo-chat-markdown.js";
import { chatPage } from "../src/contabo-chat-page.js";
import { registerContaboChatRoutes } from "../src/contabo-chat-routes.js";
import { CHAT_MODES, streamTurn, VERIFY_PROMPT, type StreamEvent } from "../src/contabo-chat-stream.js";

// Streamed answers and modes against a loopback fake of the private gateway (server-sent events). Synthetic texts only.
type Env = { Variables: { user: { id: string } } };
const OPERATOR = "fixture-operator";
const TOKEN = "contabo-chat-fixture-token-not-a-real-secret";
const BASE = "/api/qualification/contabo/chat";

type Chunk = { reasoning?: string; content?: string; finish?: string };
function sse(res: ServerResponse, chunks: Chunk[], opts: { delayMs?: number; timings?: boolean } = {}) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  let i = 0;
  const next = () => {
    if (res.destroyed) return;
    if (i >= chunks.length) {
      if (opts.timings !== false) res.write(`data: ${JSON.stringify({ choices: [], timings: { predicted_per_second: 3.25, predicted_n: 7 } })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    const c = chunks[i++];
    const delta: Record<string, string> = {};
    if (c.reasoning) delta.reasoning_content = c.reasoning;
    if (c.content) delta.content = c.content;
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: c.finish ?? null }] })}\n\n`);
    if (opts.delayMs) setTimeout(next, opts.delayMs); else next();
  };
  next();
}

async function gateway(t: TestContext) {
  const bodies: Record<string, unknown>[] = [];
  let handler = (res: ServerResponse, _n: number) => sse(res, [{ reasoning: "je calcule" }, { content: "Bon" }, { content: "jour", finish: "stop" }]);
  const server = createServer((req, res) => {
    void (async () => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401).end(); return; }
      if (req.url === "/v1/models") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "deepseek-9b" }, { id: "qwen4-35b-a3b" }] })); return; }
      bodies.push(JSON.parse(body));
      handler(res, bodies.length);
    })().catch(() => res.destroy());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); });
  const port = (server.address() as { port: number }).port;
  return { port, bodies, config: { port, token: TOKEN, timeoutMs: 20_000, host: "127.0.0.1" }, set: (h: typeof handler) => { handler = h; } };
}

function app(port: number) {
  const env = { CONTABO_PILOT_ENABLED: "1", CONTABO_PILOT_OPERATOR_ID: OPERATOR, CONTABO_PILOT_TOKEN: TOKEN, CONTABO_PILOT_PORT: String(port) };
  const a = new Hono<Env>();
  const api = new Hono<Env>();
  api.use("*", async (c, next) => { c.set("user", { id: OPERATOR }); await next(); });
  registerContaboChatRoutes(api, () => env, () => null);
  a.route("/api", api);
  return a;
}
const events = (text: string) => text.split("\n\n").filter(Boolean).map((block) => {
  const ev = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
  return { ev, data: JSON.parse(block.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n")) as Record<string, unknown> };
});

test("THINK streams the reasoning apart from the answer and reports speed", async (t) => {
  const g = await gateway(t);
  const seen: StreamEvent[] = [];
  const r = await streamTurn(g.config, [{ role: "user", content: "Salut" }], "think", (e) => seen.push(e));
  assert.equal(r.answer, "Bonjour");
  assert.deepEqual([r.mode, r.truncated, r.completionTokens, r.tokensPerSecond], ["think", false, 7, 3.25]);
  assert.ok(r.firstTokenMs !== null && r.firstTokenMs >= 0);
  assert.deepEqual(seen, [{ type: "phase", phase: "answer" }, { type: "thinking", text: "je calcule" }, { type: "answer", text: "Bon" }, { type: "answer", text: "jour" }]);
  assert.equal(g.bodies[0].stream, true);
  assert.equal(g.bodies[0].model, "qwen4-35b-a3b"); // the preferred alias, not the router list's first
  assert.equal(g.bodies[0].chat_template_kwargs, undefined);
  assert.equal(g.bodies[0].max_tokens, CHAT_MODES.think.maxTokens);
});

test("FAST turns the model's reasoning off; DEEP THINK checks its own draft in a second pass", async (t) => {
  const g = await gateway(t);
  await streamTurn(g.config, [{ role: "user", content: "Vite" }], "fast", () => {});
  assert.deepEqual(g.bodies[0].chat_template_kwargs, { enable_thinking: false });
  assert.equal(g.bodies[0].max_tokens, CHAT_MODES.fast.maxTokens);
  g.set((res, n) => sse(res, [{ content: n === 2 ? "Brouillon" : "Corrigé", finish: "stop" }]));
  const phases: string[] = [];
  const r = await streamTurn(g.config, [{ role: "user", content: "17+25" }], "deep", (e) => { if (e.type === "phase") phases.push(e.phase); });
  assert.deepEqual(phases, ["draft", "verify"]);
  assert.equal(r.answer, "Corrigé");
  assert.ok(r.draftMs !== null);
  const second = g.bodies[2].messages as { role: string; content: string }[];
  assert.deepEqual(second.slice(-2), [{ role: "assistant", content: "Brouillon" }, { role: "user", content: VERIFY_PROMPT }]);
});

test("a cut stream, a refused key, a tool call or a busy gateway is an error, never a half answer", async (t) => {
  const g = await gateway(t);
  const ask = () => streamTurn(g.config, [{ role: "user", content: "x" }], "think", () => {});
  g.set((res) => sse(res, [{ content: "à moi" }], { timings: false }));
  await assert.rejects(ask, /gateway_response_invalid/);
  g.set((res) => { res.writeHead(429, { "content-type": "application/json" }).end("{}"); });
  await assert.rejects(ask, /gateway_busy/);
  g.set((res) => { res.writeHead(200, { "content-type": "text/event-stream" }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{}] }, finish_reason: null }] })}\n\n`); });
  await assert.rejects(ask, /gateway_response_invalid/);
  await assert.rejects(streamTurn({ ...g.config, token: "x".repeat(40) }, [{ role: "user", content: "x" }], "fast", () => {}), /gateway_unauthorized/);
});

test("stopping cancels the request to the gateway", async (t) => {
  const g = await gateway(t);
  g.set((res) => sse(res, Array.from({ length: 50 }, () => ({ content: "." })), { delayMs: 40 }));
  const controller = new AbortController();
  let got = 0;
  const run = streamTurn(g.config, [{ role: "user", content: "long" }], "think", (e) => { if (e.type === "answer" && ++got === 2) controller.abort(); }, controller.signal);
  await assert.rejects(run, /probe_cancelled/);
});

test("the stream route relays phases, reasoning and answer, then a summary; one request at a time", async (t) => {
  const g = await gateway(t);
  const a = app(g.port);
  const post = (body: unknown) => a.request(BASE + "/stream", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = await post({ messages: [{ role: "user", content: "Salut" }], mode: "think" });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /^text\/event-stream/);
  const list = events(await r.text());
  assert.deepEqual(list.map((e) => e.ev), ["phase", "thinking", "answer", "answer", "done"]);
  assert.equal(list.at(-1)?.data.answer, "Bonjour");
  assert.equal(list.at(-1)?.data.mode, "think");
  for (const bad of [{ messages: [{ role: "user", content: "x" }], mode: "turbo" }, { messages: [{ role: "user", content: "x" }], mode: "fast", model: "x" }, [1]]) {
    const refused = await post(bad);
    assert.deepEqual([refused.status, ((await refused.json()) as { code: string }).code], [400, "invalid_conversation"]);
  }
  g.set((res) => sse(res, Array.from({ length: 10 }, (_, i) => ({ content: ".", finish: i === 9 ? "stop" : undefined })), { delayMs: 30 }));
  const first = post({ messages: [{ role: "user", content: "un" }], mode: "fast" });
  const firstResponse = await first;
  const second = await post({ messages: [{ role: "user", content: "deux" }], mode: "fast" });
  assert.deepEqual([second.status, ((await second.json()) as { code: string }).code], [429, "chat_busy"]);
  assert.equal(events(await firstResponse.text()).at(-1)?.ev, "done");
  const after = await post({ messages: [{ role: "user", content: "trois" }], mode: "fast" });
  assert.equal(events(await after.text()).at(-1)?.ev, "done");
  g.set((res) => { res.writeHead(503, { "content-type": "application/json" }).end("{}"); });
  const failed = events(await (await post({ messages: [{ role: "user", content: "x" }] })).text());
  assert.deepEqual(failed.at(-1), { ev: "error", data: { outcome: "failed", code: "gateway_unavailable" } });
});

test("Markdown: code blocks, lists, tables and emphasis render; HTML and unsafe links never do", () => {
  const html = renderMarkdown("## Titre\n\nDu **gras**, de l'*italique* et `a<b`.\n\n- un\n- deux\n\n1. premier\n2. second\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```python\nprint('<x>')\nif a and b: pass\n```\n\n[lien](https://exemple.org/a)");
  assert.match(html, /<h4>Titre<\/h4>/);
  assert.match(html, /<strong>gras<\/strong>/);
  assert.match(html, /<em>italique<\/em>/);
  assert.match(html, /<code>a&lt;b<\/code>/);
  assert.match(html, /<ul><li>un<\/li><li>deux<\/li><\/ul>/);
  assert.match(html, /<ol><li>premier<\/li><li>second<\/li><\/ol>/);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(html, /<pre data-lang="python"><code>print\(&#39;&lt;x&gt;&#39;\)\nif a and b: pass<\/code><\/pre>/);
  assert.match(html, /<a href="https:\/\/exemple.org\/a" target="_blank" rel="noopener noreferrer">lien<\/a>/);
  const attacks = [
    "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "[x](javascript:alert(1))", "[x](https://a.b/\"onmouseover=alert(1))",
    "```\n</code></pre><script>alert(1)</script>\n```", "| <b>x</b> |\n|---|\n| <svg onload=alert(1)> |", "`<i>` **<u>x</u>**", "> <iframe src=//x>",
  ];
  for (const a of attacks) {
    const out = renderMarkdown(a);
    assert.doesNotMatch(out, /<(script|img|svg|iframe|b>|i>|u>)/i, a);
    assert.doesNotMatch(out, /href="(?!https?:\/\/)/, a);
    assert.doesNotMatch(out, /"\s*onmouseover/, a);
  }
  assert.equal(renderMarkdown("```js\nlet a = 1;"), '<pre data-lang="js"><code>let a = 1;</code></pre>', "a still-streaming block shows as code");
});

test("the page's embedded renderer is the same function and runs outside Node", () => {
  const page = chatPage("bm9uY2U=");
  const script = /<script nonce="bm9uY2U=">([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "";
  const head = script.slice(0, script.indexOf("\nconst BASE="));
  const fn = runInNewContext(head + "\nrenderMarkdown", {}) as (s: string) => string;
  assert.equal(fn("**a** `<b>`"), renderMarkdown("**a** `<b>`"));
  assert.doesNotMatch(page, /<\/script>[\s\S]*<\/script>[\s\S]*<\/script>/);
  for (const mode of ["fast", "think", "deep"]) assert.match(page, new RegExp(`value="${mode}"`));
});
