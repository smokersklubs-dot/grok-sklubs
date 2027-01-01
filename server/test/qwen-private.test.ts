import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-qwen-private-test-"));
process.env.SESSION_SECRET = "qwen-private-test-secret-qwen-private-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const qp = await import("../src/qwen-private.js");
const { users } = await import("../src/store.js");
const { modelAvailable, resolveModel, defaultModelRef, ProviderError } = await import("../src/llm/index.js");
const { operatorPaid } = await import("../src/hosted.js");
const { equivalentRate, equivalentUsd, equivalentOf, pricedRate } = await import("../src/equivcost.js");

const TOKEN = "t".repeat(40);
type Seen = { path: string; auth: string; body: any };

/** A fake gateway with the real one's contract (smokersklubs-dot/contabo gateway/server.py): no network leaves this machine. */
async function fakeGateway(mode: "ok" | "busy" | "deny" | "inventory-busy" = "ok", models = ["deepseek-9b", "kimi-k3-9b", "qwen4-35b-a3b"]): Promise<{ server: Server; port: number; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const auth = req.headers.authorization ?? "";
      seen.push({ path: req.url ?? "", auth, body: raw ? JSON.parse(raw) : null });
      if (req.url === "/healthz") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"status":"gateway alive"}'); return; }
      if (mode === "deny" || auth !== `Bearer ${TOKEN}`) { res.writeHead(401, { "content-type": "application/json" }); res.end('{"error":"unauthorized"}'); return; }
      if (req.url === "/v1/models") {
        if (mode === "inventory-busy") { res.writeHead(429, { "content-type": "application/json" }); res.end('{"error":"inventory busy"}'); return; }
        const b = JSON.stringify({ data: models.map(id => ({ id })) });
        res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(b) }); res.end(b); return;
      }
      if (mode === "busy") { res.writeHead(429, { "content-type": "application/json" }); res.end('{"error":"pilot busy; retry later"}'); return; }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      send({ choices: [{ delta: { reasoning_content: "Je réfléchis" } }] });
      send({ choices: [{ delta: { content: "Bonjour " } }] });
      send({ choices: [{ delta: { content: "!" }, finish_reason: "stop" }], timings: { prompt_n: 90, cache_n: 10, predicted_n: 20, predicted_per_second: 5 } });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port, seen };
}
const useGateway = (port: number, extra: Record<string, string> = {}) =>
  qp._setQwenEnv(() => ({ QWEN_GATEWAY_HOST: "127.0.0.1", QWEN_GATEWAY_PORT: String(port), QWEN_GATEWAY_TOKEN: TOKEN, ...extra }));

const owner = users.create("owner@example.com", "Owner", "unused", "fr");
const customer = users.create("customer@example.com", "Client", "unused", "fr");

test("settings: found by itself at qwen-gateway:8000, overridable, switchable off, never a URL", () => {
  const d = qp.qwenSettings({});
  assert.equal(d.host, "qwen-gateway"); assert.equal(d.port, 8000); assert.equal(d.token, null); assert.equal(d.forCustomers, false);
  assert.equal(d.maxTokens, 32768, "sortie au maximum de la passerelle par defaut");
  assert.equal(d.contextTokens, 1_048_576, "fenetre commune au maximum entraine (35B) par defaut");
  assert.equal(d.timeoutMs, 21_600_000, "six heures par defaut: aucun plafond court sur un plein contexte CPU");
  assert.equal(qp.qwenBudgetContext("kimi-k3-9b", d.contextTokens!), 262_144, "chaque modele garde son propre maximum");
  assert.equal(qp.qwenBudgetContext("qwen4-35b-a3b", d.contextTokens!), 1_048_576);
  assert.deepEqual(qp.QWEN_MODEL_CONTEXT, { "qwen4-35b-a3b": 1_048_576, "deepseek-9b": 262_144, "kimi-k3-9b": 262_144, "venus": 4096 });
  assert.deepEqual(qp.qwenConfig(d), { problem: "no_token" });
  assert.deepEqual(qp.qwenConfig(qp.qwenSettings({ QWEN_GATEWAY_HOST: "off", QWEN_GATEWAY_TOKEN: TOKEN })), { problem: "off" });
  assert.deepEqual(qp.qwenConfig(qp.qwenSettings({ QWEN_GATEWAY_HOST: "http://evil.example/x", QWEN_GATEWAY_TOKEN: TOKEN })), { problem: "invalid" });
  assert.deepEqual(qp.qwenConfig(qp.qwenSettings({ QWEN_GATEWAY_TOKEN: "short" })), { problem: "invalid" });
  assert.deepEqual(qp.qwenConfig(qp.qwenSettings({ QWEN_GATEWAY_PORT: "80a", QWEN_GATEWAY_TOKEN: TOKEN })), { problem: "invalid" });
  const ok = qp.qwenConfig(qp.qwenSettings({ QWEN_GATEWAY_TOKEN: TOKEN }));
  assert.ok("config" in ok && ok.config.host === "qwen-gateway" && ok.config.port === 8000);
  assert.ok("config" in ok && ok.config.timeoutMs === 21_600_000);
  const orch = qp.qwenOrchestrator({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: TOKEN, CONTABO_ORCHESTRATOR_TIMEOUT_MS: "21600000" });
  assert.ok(orch !== null && orch !== "invalid" && orch.timeoutMs === 21_600_000, "le delai orchestrateur accepte six heures");
});

test("who may use it: the owner always, other accounts only when shared; never an implicit default", async () => {
  const g = await fakeGateway();
  try {
    useGateway(g.port);
    assert.equal(qp.qwenAllowedFor(owner.id), true);
    assert.equal(qp.qwenAllowedFor(customer.id), false);
    assert.equal(modelAvailable(qp.QWEN_PRIVATE_REF, owner.id), true);
    assert.equal(modelAvailable(qp.QWEN_PRIVATE_REF, customer.id), false);
    assert.equal(modelAvailable(qp.QWEN_PRIVATE_REF, null), false);
    assert.notEqual(defaultModelRef(), qp.QWEN_PRIVATE_REF);
    assert.equal(resolveModel(qp.QWEN_PRIVATE_REF, owner.id).model, "qwen4-35b-a3b");
    assert.equal((await qp.qwenModelChoices(customer.id, "fr")).length, 0);
    useGateway(g.port, { QWEN_PRIVATE_FOR_CUSTOMERS: "1" });
    assert.equal(modelAvailable(qp.QWEN_PRIVATE_REF, customer.id), true);
    assert.equal(operatorPaid(customer.id, qp.QWEN_PRIVATE_ID), false, "0 per message: never counted on the operator's budget");
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("picker entries: one per model the engine serves, ready with no developer note; greyed out with a clear French reason otherwise", async () => {
  const g = await fakeGateway();
  try {
    useGateway(g.port);
    const ready = await qp.qwenModelChoices(owner.id, "fr");
    assert.deepEqual(ready.map((m) => m.ref), ["qwenprive:qwen4-35b-a3b", "qwenprive:deepseek-9b", "qwenprive:kimi-k3-9b"]);
    assert.equal(ready[0].provider, "Qwen (serveur privé)");
    assert.equal(ready[1].model, "DeepSeek V4.1 Flash 9B");
    for (const m of ready) {
      assert.equal(m.costPerMessage, 0);
      assert.equal(m.unavailable, undefined);
      assert.equal(m.note, undefined);
    }
    assert.ok(g.seen.some((s) => s.path === "/v1/models" && s.auth === `Bearer ${TOKEN}`));
    // Found without its key: detected through /healthz (no token sent), and the missing variable is named.
    qp._setQwenEnv(() => ({ QWEN_GATEWAY_HOST: "127.0.0.1", QWEN_GATEWAY_PORT: String(g.port) }));
    const noKey = await qp.qwenModelChoices(owner.id, "fr");
    assert.equal(noKey[0]?.unavailable, true);
    assert.match(noKey[0]!.note!, /QWEN_GATEWAY_TOKEN/);
    assert.equal(g.seen.filter((s) => s.path === "/healthz").every((s) => s.auth === ""), true);
  } finally { g.server.close(); qp._setQwenEnv(null); }
  // Nothing listens: unavailable, with the fallback said.
  useGateway(g.port);
  const down = await qp.qwenModelChoices(owner.id, "fr");
  assert.equal(down[0]?.unavailable, true);
  assert.match(down[0]!.note!, /Indisponible pour le moment.*modèle de secours/);
  qp._setQwenEnv(null);
});

test("a cold inference never invents model inventory; a subsequent picker reads the single served alias", async () => {
  for (const mode of ["ok", "busy"] as const) {
    const g = await fakeGateway(mode, ["deepseek-9b"]);
    try {
      useGateway(g.port);
      const turn = qp.qwenProvider.runTurn({ model: "deepseek-9b", system: "", effort: "low", tools: [], messages: [{ role: "user", content: [{ type: "text", text: "Bonjour" }] }] });
      if (mode === "busy") await assert.rejects(turn, (e: unknown) => e instanceof ProviderError && e.status === 429);
      else await turn;
      const choices = await qp.qwenModelChoices(owner.id, "fr");
      assert.deepEqual(choices.map(m => m.ref), ["qwenprive:deepseek-9b"]);
      assert.equal(choices[0].unavailable, undefined);
      assert.ok(g.seen.some(r => r.path === "/v1/models"));
    } finally { g.server.close(); qp._setQwenEnv(null); }
  }
});

test("Agent Venus requires an advertised exact alias and respects the observed serving window", async () => {
  const g = await fakeGateway("ok", ["venus"]);
  try {
    useGateway(g.port);
    const choices = await qp.qwenModelChoices(owner.id, "fr");
    assert.deepEqual(choices.map(m => m.ref), ["qwenprive:venus"]);
    assert.equal(choices[0].unavailable, undefined);
    assert.equal(qp.qwenBudgetContext("venus", 1_048_576), 4096);
    await qp.qwenProvider.runTurn({ model: "venus", system: "", effort: "low", tools: [], maxTokens: 32768, messages: [{ role: "user", content: [{ type: "text", text: "Bonjour" }] }] });
    const inference = g.seen.find(x => x.path === "/v1/chat/completions")!;
    assert.equal(inference.body.model, "venus");
    assert.ok(inference.body.max_tokens <= 1792);
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("busy inventory without a confirmed alias never makes speculative models selectable", async () => {
  const g = await fakeGateway("inventory-busy");
  try {
    useGateway(g.port);
    const choices = await qp.qwenModelChoices(owner.id, "fr");
    assert.ok(choices.every(m => m.unavailable === true));
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("a bot's turn: tools declared as text (the gateway takes no native tools), streamed, usage at 0 $ with tokens, reasoning share and time", async () => {
  const g = await fakeGateway();
  try {
    useGateway(g.port);
    const texts: string[] = [];
    let alive = 0;
    const res = await qp.qwenProvider.runTurn({
      model: "qwen4-35b-a3b", system: "Tu es un bot.", effort: "high", onText: (d) => texts.push(d), onActivity: () => { alive++; },
      tools: [{ name: "web_search", description: "x", inputSchema: { type: "object", properties: {} } }],
      messages: [
        { role: "user", content: [{ type: "text", text: "Salut" }, { type: "image", mediaType: "image/png", data: "AAAA" }] },
        { role: "assistant", content: [{ type: "tool_use", id: "1", name: "web_search", input: {} }] },
        { role: "user", content: [{ type: "tool_result", toolUseId: "1", content: [{ type: "text", text: "résultat" }] }] },
      ],
    });
    assert.equal(texts.join(""), "Bonjour !");
    assert.ok(alive >= 1);
    assert.deepEqual(res.content, [{ type: "text", text: "Bonjour !" }]);
    assert.equal(res.usage.costUsd, 0);
    assert.equal(res.usage.inputTokens, 100); assert.equal(res.usage.cachedTokens, 10); assert.equal(res.usage.outputTokens, 20);
    assert.equal(res.usage.reasoningTokens, Math.round(20 * 12 / 21));
    assert.ok((res.usage.durationMs ?? -1) >= 0);
    const call = g.seen.find((s) => s.path === "/v1/chat/completions")!;
    assert.deepEqual(Object.keys(call.body).sort(), ["max_tokens", "messages", "model", "stream"]);
    assert.equal(call.body.model, "qwen4-35b-a3b");
    assert.equal(res.model, "qwen4-35b-a3b");
    assert.equal(call.body.stream, true);
    assert.ok(call.body.max_tokens <= 32768);
    for (const m of call.body.messages) assert.deepEqual(Object.keys(m).sort(), ["content", "role"]);
    assert.equal(call.body.messages[0].role, "system");
    assert.match(call.body.messages[0].content, /# Tools/);
    assert.match(call.body.messages[0].content, /"name":"web_search"/);
    assert.doesNotMatch(call.body.messages[0].content, /you have no tools/);
    // The earlier call and its result travel in the same text protocol the model is taught.
    assert.ok(call.body.messages.some((m: any) => m.content === '<tool_call>\n{"name":"web_search","arguments":{}}\n</tool_call>'));
    assert.ok(call.body.messages.some((m: any) => m.content === "<tool_response>\nweb_search: résultat\n</tool_response>"));
    assert.equal(call.body.messages.at(-1).role, "user");
    assert.doesNotMatch(JSON.stringify(call.body), /AAAA/, "an image is never sent");
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("the chosen model is sent to the router; an unknown or shard id keeps the default", async () => {
  const g = await fakeGateway();
  try {
    useGateway(g.port);
    const base = { system: "", effort: "low" as const, tools: [], messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "?" }] }] };
    const chosen = await qp.qwenProvider.runTurn({ ...base, model: "deepseek-9b" });
    assert.equal(chosen.model, "deepseek-9b");
    assert.equal(g.seen.at(-1)!.body.model, "deepseek-9b");
    const fallback = await qp.qwenProvider.runTurn({ ...base, model: "Qwen4-35B-A3B-UD-Q3_K_XL-00002-of-00002" });
    assert.equal(fallback.model, "qwen4-35b-a3b");
    assert.equal(g.seen.at(-1)!.body.model, "qwen4-35b-a3b");
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("FAST for a light effort: the reasoning is switched off", async () => {
  const g = await fakeGateway();
  try {
    useGateway(g.port);
    await qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], messages: [{ role: "user", content: [{ type: "text", text: "Vite" }] }] });
    assert.deepEqual(g.seen.find((s) => s.path === "/v1/chat/completions")!.body.chat_template_kwargs, { enable_thinking: false });
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("never a dead end: down → straight to the backup model; busy → retried; refused key → named", async () => {
  const req = { model: "qwen4-35b-a3b", system: "", effort: "low" as const, tools: [], messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "?" }] }] };
  const g = await fakeGateway("busy");
  useGateway(g.port);
  await assert.rejects(qp.qwenProvider.runTurn(req), (e: unknown) => e instanceof ProviderError && e.transient && e.status === 429);
  g.server.close();
  const d = await fakeGateway("deny");
  useGateway(d.port);
  await assert.rejects(qp.qwenProvider.runTurn(req), (e: unknown) => e instanceof ProviderError && !e.transient && /QWEN_GATEWAY_TOKEN/.test(e.message));
  d.server.close();
  useGateway(d.port); // closed: nothing listens
  await assert.rejects(qp.qwenProvider.runTurn(req), (e: unknown) => e instanceof ProviderError && !e.transient && e.status === 503);
  qp._setQwenEnv(null);
});

test("history fits the small context: newest turns kept, starts and ends with the user", () => {
  const long = "x".repeat(5000);
  const msgs = Array.from({ length: 9 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: [{ type: "text" as const, text: `${i} ${long}` }] }));
  const out = qp.toGatewayMessages("S".repeat(50_000), msgs, false, 12_000);
  assert.equal(out[0].role, "system");
  assert.ok(out[0].content.length <= 4100);
  assert.equal(out[1].role, "user");
  assert.equal(out.at(-1)!.role, "user");
  assert.match(out.at(-1)!.content, /^8 /);
  assert.ok(out.reduce((n, m) => n + m.content.length, 0) <= 12_000 + 200);
});

test("the full wire prompt stays inside small context budgets, including omission markers and tool declarations", () => {
  const message = { role:"user" as const, content:[{type:"text" as const,text:"START "+ "x".repeat(20_000)+" END"}] };
  for (const budget of [1,64,256,1536,5376,12000]) {
    for (const tools of ["", "T".repeat(Math.floor(budget*.6)), "T".repeat(budget*2)]) {
      const out = qp.toGatewayMessages("S".repeat(30_000),[message],true,budget,"M".repeat(budget),tools);
      assert.ok(out.reduce((n,m)=>n+m.content.length,0)<=budget, "wire prompt must stay within "+budget);
      assert.equal(out.at(-1)!.role,"user");
      if (budget>=256) {
        assert.match(out.at(-1)!.content,/^START/);
        assert.match(out.at(-1)!.content,/END$/);
      }
      if (tools.length>budget) assert.ok(!out[0].content.includes(tools));
    }
  }
});

test("context clipping preserves a complete method and tool catalog when they fit", () => {
  const brief="guide_read sample — Vérifier le résultat avant livraison.";
  const tools="\n\n<tools>catalogue complet</tools>";
  const out=qp.toGatewayMessages("S".repeat(9000)+brief,[{role:"user",content:[{type:"text",text:"Demande"}]}],true,4096,brief,tools);
  assert.match(out[0].content,/Vérifier le résultat avant livraison/);
  assert.ok(out[0].content.endsWith(tools));
  assert.equal(out.at(-1)!.content,"Demande");
  assert.ok(out.reduce((n,m)=>n+m.content.length,0)<=4096);
});

test("direct gateway never exceeds the 1024-token context character budget", async () => {
  const g=await fakeGateway("ok",["venus"]);
  try {
    useGateway(g.port,{QWEN_GATEWAY_CONTEXT:"1024"});
    await qp.qwenProvider.runTurn({ model:"venus",system:"S".repeat(40000),effort:"max",tools:[],maxTokens:32768,
      messages:[{role:"user",content:[{type:"text",text:"START "+"X".repeat(25000)+" END"}]}] });
    const body=g.seen.find(x=>x.path==="/v1/chat/completions")!.body;
    const input=body.messages.reduce((n:number,m:{content:string})=>n+m.content.length,0);
    assert.ok(input<=(1024-body.max_tokens-256)*3);
    assert.match(body.messages.at(-1).content,/^START/);
    assert.match(body.messages.at(-1).content,/END$/);
  } finally {g.server.close();qp._setQwenEnv(null);}
});

test("equivalent cost: Qwen at its public price; subscriptions and free variants priced like their API model; unknown stays unknown", () => {
  const qwen = equivalentRate("qwen4-35b-a3b")!;
  assert.deepEqual(qwen.prices, [0.06, 0.36, 0.003]);
  assert.equal(qwen.approximate, true);
  assert.match(qwen.source, /alibabacloud\.com/);
  // 1 M fresh input + 100 k cached + 1 M output: 0.06 + 0.0003 + 0.36
  assert.equal(Number(equivalentUsd(qwen, { inputTokens: 1_100_000, cachedTokens: 100_000, outputTokens: 1_000_000 }).toFixed(6)), 0.4203);
  assert.equal(equivalentRate("claude-code:claude-opus-5-5")!.basis, "claude-opus-5-5");
  assert.equal(equivalentRate("claude-code:claude-opus-5-5")!.approximate, false);
  assert.equal(equivalentRate("claude-code:default")!.approximate, true);
  assert.equal(equivalentRate("codex:gpt-5-mini")!.basis, "gpt-5-mini");
  assert.deepEqual(equivalentRate("z-ai/glm-5.3-flash")!.prices, [0.15, 0.5, 0.03]);
  assert.equal(equivalentRate("kilo-auto/free"), null, "a router picks an unknown model: no equivalent is guessed");
  assert.equal(equivalentRate("my-local-model"), null);
  assert.equal(equivalentOf("gpt-5", { inputTokens: 10, outputTokens: 10, cachedTokens: 0 }, 0.5), 0.5, "a paid call's equivalent is its real cost");
  assert.equal(equivalentOf("my-local-model", { inputTokens: 10, outputTokens: 10, cachedTokens: 0 }, 0), null);
  // The owner's rule « tout doit être chiffré »: the usage page prices those at a comparable vendor model, marked approximate.
  const near = pricedRate("my-local-model")!;
  assert.equal(near.approximate, true);
  assert.deepEqual(near.prices, [0.15, 0.47, 0.016]);
  assert.match(near.source, /openrouter\.ai/);
  assert.equal(pricedRate("kilo-auto/free")!.approximate, true);
  assert.equal(pricedRate("qwen4-35b-a3b")!.basis, qwen.basis, "a model's own public price wins over the comparable one");
  assert.equal(pricedRate(""), null);
});

test("usage line and summary: real cost 0, equivalent cost, saved total, reasoning tokens and time", async () => {
  const { record, summary } = await import("../src/usage.js");
  const { bots } = await import("../src/store.js");
  const bot = bots.primary(owner.id) ?? bots.create(owner.id, { name: "Test" } as never);
  record(owner.id, bot.id, "qwen4-35b-a3b", { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedTokens: 0, costUsd: 0, reasoningTokens: 400_000, durationMs: 90_000 });
  record(owner.id, bot.id, "my-local-model", { inputTokens: 500, outputTokens: 500, cachedTokens: 0, costUsd: 0 });
  const s = summary(owner.id);
  assert.equal(s.totals.costUsd, 0);
  // my-local-model has no public price: priced like Qwen3.8 Flash (500 × 0.15 + 500 × 0.47 per million = 0.00031 $).
  assert.equal(Number(s.totals.equivalentUsd.toFixed(6)), 0.42031);
  assert.equal(Number(s.totals.savedUsd.toFixed(6)), 0.42031);
  assert.equal(s.totals.reasoningTokens, 400_000);
  assert.equal(s.totals.durationMs, 90_000);
  assert.equal(s.totals.noEquivalentTokens, 0, "every free line is priced");
  assert.equal(s.totals.approxEquivalentTokens, 2_001_000, "the quantised Qwen and the local model are estimates");
});

test("the private CPU reads only an explicit owner's command, never replay, mail, an API or a file", async () => {
  const { directCpuCommand } = await import("../src/agent/cpucommand.js");
  const direct = { kind: "user", text: "Recherche approfondie : Télescope lunaire | Quels capteurs ?" } as const;
  const command = directCpuCommand(direct);
  assert.equal(command?.name, "deep_research_start");
  assert.deepEqual(command?.input.plan, ["Télescope lunaire", "Quels capteurs ?"]);
  for (const extra of [{ continuation: "restart" }, { member: {} }, { api: {} }, { channel: "telegram" },
    { attachments: [{}] }, { voice: true }, { goal: "x" }, { skill: {} }, { kind: "routine" }, { kind: "bot" }])
    assert.equal(directCpuCommand({ ...direct, ...extra } as any), undefined);
  for (const text of ["Explique la recherche approfondie : test", "Recherche approfondie : https://exemple.fr",
    "Deep research: me@example.org", "Deep research: file.txt", "Deep research: one | one", "Deep research: [secret]"])
    assert.equal(directCpuCommand({ kind: "user", text }), undefined);
});

test("in a real turn Ollobu queues one explicit CPU research job through the built-in tool", async () => {
  const g = await fakeGateway();
  const { rows, bots } = await import("../src/store.js");
  const { submitUserMessage, inQueue } = await import("../src/agent/loop.js");
  const { listReports } = await import("../src/researchreports.js");
  try {
    useGateway(g.port);
    const bot = bots.create(owner.id, { name: "CPU", model: qp.QWEN_PRIVATE_REF });
    const text = "Recherche approfondie : Télescope lunaire | Quels capteurs ?";
    rows.append(bot, { kind: "message", role: "user", text });
    submitUserMessage(bot, text);
    await inQueue(bot.id, async () => {});
    const jobs = listReports(bot);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].state, "queued");
    assert.deepEqual(jobs[0].brief.plan, ["Télescope lunaire", "Quels capteurs ?"]);
    assert.equal(jobs[0].brief.includeX, false);
    assert.ok(rows.list(bot.id, bot.generation).some(r => r.body.kind === "step" &&
      r.body.tool === "deep_research_start" && r.body.status === "done"));
    const script = "Crée une vidéo Améthyste : Une idée brillante | Prend vie | Dans ton studio";
    rows.append(bot, { kind: "message", role: "user", text: script });
    submitUserMessage(bot, script);
    await inQueue(bot.id, async () => {});
    const steps = rows.list(bot.id, bot.generation).filter(r => r.body.kind === "step" &&
      r.body.tool === "video_studio_create" && r.body.status === "done");
    assert.equal(steps.length, 1);
    assert.equal(listReports(bot).length, 1);
    const replies = rows.list(bot.id, bot.generation).flatMap(({ body }) =>
      body.kind === "message" && body.role === "assistant" && !body.page ? [body.text] : []);
    assert.equal(replies.length, 2);
    const read = "Lis ces pages : lunar telescope | https://example.org/a | https://example.org/b";
    rows.append(bot, { kind: "message", role: "user", text: read });
    submitUserMessage(bot, read);
    await inQueue(bot.id, async () => {});
    const scoped = listReports(bot).find(r => r.brief.mode === "pages");
    assert.ok(scoped);
    assert.deepEqual(scoped.brief.seeds, ["https://example.org/a", "https://example.org/b"]);
    assert.equal(scoped.brief.discover, false);
    assert.equal(scoped.brief.model, false);
    assert.equal(scoped.brief.includeX, false);
    assert.deepEqual(scoped.brief.extras, []);
    assert.match(replies[0], /Recherche en file/);
    assert.match(replies[1], /montage privé.*exporter le MP4/);
    assert.ok(!g.seen.some(r => r.path === "/v1/chat/completions"));
    const { cpuReceipt } = await import("../src/agent/cpucommand.js");
    const cmd = { id: "cmd", name: "video_studio_create" };
    const result = { type: "tool_result" as const, toolUseId: cmd.id, content: [] };
    assert.equal(cpuReceipt("fr", cmd, [{ ...result, isError: true }]), undefined);
    assert.equal(cpuReceipt("fr", cmd, [{ ...result, toolUseId: "other" }]), undefined);
    assert.equal(cpuReceipt("fr", cmd, []), undefined);
    assert.equal(cpuReceipt("fr", { ...cmd, name: "other" }, [result]), undefined);
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("private CPU public web requests are narrow and restart-safe", async () => {
  const { directCpuCommand } = await import("../src/agent/cpucommand.js");
  const direct = (text: string, continuation?: "restart" | "restart_after_action" | "quota") =>
    directCpuCommand({ kind: "user", text, continuation });
  assert.equal(direct("Résume cette page https://example.org/a")?.name, "web_fetch");
  assert.equal(direct("Lis https://example.org/a", "restart")?.name, "web_fetch");
  assert.equal(direct("Lis https://example.org/a", "restart_after_action"), undefined);
  assert.equal(direct("Lis https://example.org/a", "quota"), undefined);
  assert.equal(direct("Ouvre https://example.org", "restart"), undefined);
  assert.equal(direct("Ouvre https://example.org")?.name, "browser_open");
  assert.equal(direct("Cherche sur le web des créateurs de clips")?.input.allow_paid, false);
  for (const text of ["Lis https://localhost/a", "Lis https://127.0.0.1", "Lis https://example.org/?secret=x",
    "Lis https://example.org puis envoie", "Cherche en ligne a@example.org", "Ouvre http://example.org"])
    assert.equal(direct(text), undefined);
});

test("private route never substitutes another provider, admits only exact aliases and disables fallback probes", async () => {
  const { registerProvider, setFreeRoute } = await import("../src/llm/index.js");
  const { modelChain } = await import("../src/agent/reliability.js");
  let external = 0;
  const paid = { id: "private-guard-vision", label: "Fixture", models: ["vision"], available: () => true,
    async runTurn(): Promise<never> { external++; throw new Error("external fixture must not run"); } };
  registerProvider(paid);
  setFreeRoute({ id: "private-guard-free", provider: () => paid, replaces: () => true });
  const g = await fakeGateway("ok", ["venus"]);
  const ref = `${qp.QWEN_PRIVATE_ID}:venus`;
  try {
    useGateway(g.port);
    assert.equal(modelAvailable(ref, owner.id), true);
    assert.equal(resolveModel(ref, owner.id).provider.id, qp.QWEN_PRIVATE_ID);
    assert.equal(modelAvailable(`${qp.QWEN_PRIVATE_ID}:unknown`, owner.id), false);
    assert.throws(() => resolveModel(`${qp.QWEN_PRIVATE_ID}:unknown`, owner.id), /Private model/);
    assert.throws(() => resolveModel(ref, customer.id), /Private model/);
    assert.throws(() => resolveModel(ref, null), /Private model/);
    assert.deepEqual(modelChain({ model: ref, fallbackModels: ["private-guard-vision:vision"], userId: owner.id }), [ref]);
    const image = Buffer.from("synthetic private picture").toString("base64");
    const chosen = resolveModel(ref, owner.id);
    await chosen.provider.runTurn({ model: chosen.model, system: "fixture", tools: [], effort: "low", maxTokens: 32,
      messages: [{ role: "user", content: [{ type: "text", text: "Bonjour" }, { type: "image", mediaType: "image/png", data: image }] }] });
    assert.equal(external, 0);
    assert.ok(g.seen.some(x => x.body?.model === "venus"));
    assert.ok(!JSON.stringify(g.seen).includes(image), "no picture bytes reach the private text gateway or another model");
    qp._setQwenEnv(() => ({ QWEN_GATEWAY_HOST: "off" }));
    assert.equal(modelAvailable(ref, owner.id), false);
    assert.throws(() => resolveModel(ref, owner.id), /Private model/);
    assert.equal(external, 0);
  } finally {
    setFreeRoute(null);
    g.server.close();
    qp._setQwenEnv(null);
  }
});
