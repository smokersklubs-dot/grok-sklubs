import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-qwen-tools-test-"));
process.env.SESSION_SECRET = "qwen-tools-test-secret-qwen-tools-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const qp = await import("../src/qwen-private.js");
const qt = await import("../src/qwen-tools.js");
const { users } = await import("../src/store.js");

const TOKEN = "t".repeat(40);
const owner = users.create("owner@example.com", "Owner", "unused", "fr");
const TOOLS = [
  { name: "memory_search", description: "Search notes.", inputSchema: { type: "object" as const, properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "file_save", description: "Save a file.", inputSchema: { type: "object" as const, properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
];

/** A fake gateway answering a script of streamed replies (one per completion call), keeping every request body. */
async function scriptedGateway(script: { deltas: string[]; finish?: string }[]): Promise<{ server: Server; port: number; bodies: any[] }> {
  const bodies: any[] = [];
  let at = 0;
  const server = createServer((req: IncomingMessage, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      if (req.url === "/v1/models") { const b = '{"data":[{"id":"qwen4-35b-a3b"}]}'; res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(b) }); res.end(b); return; }
      bodies.push(raw ? JSON.parse(raw) : null);
      const step = script[Math.min(at++, script.length - 1)];
      res.writeHead(200, { "content-type": "text/event-stream" });
      step.deltas.forEach((d, i) => {
        const last = i === step.deltas.length - 1;
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: d }, ...(last ? { finish_reason: step.finish ?? "stop" } : {}) }] })}\n\n`);
      });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port, bodies };
}
const useGateway = (port: number) =>
  qp._setQwenEnv(() => ({ QWEN_GATEWAY_HOST: "127.0.0.1", QWEN_GATEWAY_PORT: String(port), QWEN_GATEWAY_TOKEN: TOKEN }));
const ask = (extra: Record<string, unknown> = {}) => qp.qwenProvider.runTurn({
  model: "qwen4-35b-a3b", system: "Tu es un bot.", effort: "low", tools: TOOLS,
  messages: [{ role: "user", content: [{ type: "text", text: "Cherche mes notes sur le carton." }] }], ...extra,
} as never);

test("declaration: offered tools as JSON in the system prompt, tool_search catalog kept, nothing without tools", () => {
  const brief = qt.toolBrief(TOOLS, []);
  assert.match(brief, /# Tools/);
  assert.match(brief, /"name":"memory_search"/);
  assert.match(brief, /"required":\["query"\]/);
  assert.equal(qt.toolBrief([], []), "");
  const many = [...TOOLS, { name: "tool_search", description: "Load tools.", inputSchema: { type: "object" as const, properties: { query: { type: "string" } } } },
    ...Array.from({ length: 40 }, (_, i) => ({ name: `extra_${i}`, description: `Extra tool ${i}.`, inputSchema: { type: "object" as const, properties: {} } }))];
  const split = qt.toolBrief(many, []);
  assert.match(split, /Other tools \(call tool_search/);
  assert.match(split, /- extra_39: Extra tool 39\./);
  assert.doesNotMatch(split, /"name":"extra_39"/, "deferred tools are catalogued, not declared in full");
});

test("parsing: trailing blocks only, several calls, quoted or repaired arguments; prose and bad JSON stay text", () => {
  const one = qt.parseToolCalls('Je regarde.\n<tool_call>\n{"name":"memory_search","arguments":{"query":"carton"}}\n</tool_call>');
  assert.equal(one.text, "Je regarde.");
  assert.equal(one.calls.length, 1);
  assert.equal(one.calls[0].name, "memory_search");
  assert.deepEqual(one.calls[0].input, { query: "carton" });
  assert.match(one.calls[0].id, /^qwen-/);
  const two = qt.parseToolCalls('<tool_call>{"name":"memory_search","arguments":"{\\"query\\":\\"a\\"}"}</tool_call>\n<tool_call>{"name":"file_save","arguments":{"path":"a.txt","content":"x",}}</tool_call>\n');
  assert.deepEqual(two.calls.map((c) => c.name), ["memory_search", "file_save"]);
  assert.deepEqual(two.calls[0].input, { query: "a" });
  assert.equal(two.text, "");
  // An example followed by prose, a broken block, a nameless block: never a call.
  for (const s of ['Voici un exemple :\n<tool_call>{"name":"memory_search","arguments":{"query":"x"}}</tool_call>\net voilà.',
    '<tool_call>pas du json</tool_call>', '<tool_call>{"arguments":{}}</tool_call>', '<tool_call>{"name":"memory_search","arguments":[1]}</tool_call>',
    'Réponse normale, sans outil.']) {
    const p = qt.parseToolCalls(s);
    assert.equal(p.calls.length, 0, s);
    assert.equal(p.text, s);
  }
  assert.equal(qt.parseToolCalls("x".repeat(10) + "<tool_call>" + "y".repeat(70_000) + "</tool_call>").calls.length, 0, "oversized block refused");
});

test("long whitespace before prose or a trailing call is parsed once without altering ordinary text", () => {
  const spaces = " \t\n\ufeff".repeat(75_000);
  const ordinary = "answer" + spaces + "x";
  let started = performance.now();
  const plain = qt.parseToolCalls(ordinary);
  assert.ok(performance.now() - started < 1000, "long internal whitespace must not block other requests");
  assert.equal(plain.text, ordinary); assert.equal(plain.calls.length, 0);
  started = performance.now();
  const parsed = qt.parseToolCalls(" answer" + spaces + '<tool_call>{"name":"memory_search","arguments":{"query":"a"}}</tool_call>' + spaces);
  assert.ok(performance.now() - started < 1000, "trailing whitespace must be linear too");
  assert.equal(parsed.text, " answer"); assert.equal(parsed.calls.length, 1);
  assert.deepEqual(parsed.calls[0].input, { query: "a" });
});

test("stream filter: the marker never leaks, even split across deltas; a partial tail is held then released", () => {
  const f = new qt.ToolCallStreamFilter();
  const shown = [f.push("Je regarde. <tool_"), f.push('call>{"name":"memory_search"'), f.push("}</tool_call>")].join("");
  assert.equal(shown, "Je regarde. ");
  assert.match(f.held, /^<tool_call>/);
  const g = new qt.ToolCallStreamFilter();
  assert.equal([g.push("Un <"), g.push("b>gras</b> et <tool"), g.push("box>")].join("") + g.held, "Un <b>gras</b> et <toolbox>");
});

test("a tool call through the fake gateway: declared, parsed, not streamed; the result comes back as <tool_response>", async () => {
  const g = await scriptedGateway([
    { deltas: ["Je cherche. <tool_", 'call>\n{"name":"memory_search","arguments":{"query":"carton"}}\n</tool_call>'] },
    { deltas: ["Trouvé : tes notes carton."] },
  ]);
  try {
    useGateway(g.port);
    const streamed: string[] = [];
    const started: string[] = [];
    const first = await ask({ onText: (d: string) => streamed.push(d), onToolStart: (_id: string, name: string) => started.push(name) });
    assert.equal(first.stopReason, "tool_use");
    assert.deepEqual(first.content.map((b) => b.type), ["text", "tool_use"]);
    assert.equal(streamed.join(""), "Je cherche. ", "the raw protocol never reaches the chat");
    assert.deepEqual(started, ["memory_search"]);
    const call = first.content[1] as { id: string; name: string; input: unknown };
    assert.match(g.bodies[0].messages[0].content, /"name":"memory_search"/);
    assert.deepEqual(Object.keys(g.bodies[0]).sort(), ["chat_template_kwargs", "max_tokens", "messages", "model", "stream"], "still no native tools field: the gateway would refuse it");
    // The agent loop runs the call and calls again with its result; the provider flattens it for the model.
    const second = await qp.qwenProvider.runTurn({
      model: "qwen4-35b-a3b", system: "Tu es un bot.", effort: "low", tools: TOOLS,
      messages: [
        { role: "user", content: [{ type: "text", text: "Cherche mes notes sur le carton." }] },
        { role: "assistant", content: first.content },
        { role: "user", content: [{ type: "tool_result", toolUseId: call.id, content: [{ type: "text", text: "Note: carton kraft 350g" }] }] },
      ],
    });
    assert.equal(second.stopReason, "end");
    assert.deepEqual(second.content, [{ type: "text", text: "Trouvé : tes notes carton." }]);
    assert.ok(g.bodies[1].messages.some((m: any) => m.content.includes('<tool_call>\n{"name":"memory_search","arguments":{"query":"carton"}}\n</tool_call>')));
    assert.ok(g.bodies[1].messages.some((m: any) => m.content === "<tool_response>\nmemory_search: Note: carton kraft 350g\n</tool_response>"));
    assert.equal(g.bodies[1].messages.at(-1).role, "user");
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("a broken or quoted block is shown as text, a cut-off block is dropped, an unknown tool is left to the loop", async () => {
  const g = await scriptedGateway([
    { deltas: ['<tool_call>{"name": oups}</tool_call>'] },
    { deltas: ['Je vais chercher.\n<tool_call>{"name":"memory_search","arguments":{"query":"car'], finish: "length" },
    { deltas: ['<tool_call>{"name":"outil_invente","arguments":{}}</tool_call>'] },
  ]);
  try {
    useGateway(g.port);
    const streamed: string[] = [];
    const broken = await ask({ onText: (d: string) => streamed.push(d) });
    assert.equal(broken.stopReason, "end");
    assert.deepEqual(broken.content, [{ type: "text", text: '<tool_call>{"name": oups}</tool_call>' }]);
    assert.equal(streamed.join(""), '<tool_call>{"name": oups}</tool_call>', "withheld, then shown once known not to be a call");
    const cutStream: string[] = [];
    const cut = await ask({ onText: (d: string) => cutStream.push(d) });
    assert.equal(cut.stopReason, "max_tokens");
    assert.deepEqual(cut.content, [{ type: "text", text: "Je vais chercher." }]);
    assert.equal(cutStream.join(""), "Je vais chercher.\n");
    const unknown = await ask();
    assert.equal(unknown.stopReason, "tool_use");
    assert.equal((unknown.content[0] as { name: string }).name, "outil_invente", "the loop answers 'no such tool' and the model can correct itself");
  } finally { g.server.close(); qp._setQwenEnv(null); }
});

test("in a real turn the loop executes the private Qwen's call and the bot answers from its result", async () => {
  const g = await scriptedGateway([
    { deltas: ['<tool_call>{"name":"memory_search","arguments":{"query":"carton"}}</tool_call>'] },
    { deltas: ["Je n'ai rien trouvé sur le carton."] },
  ]);
  const { rows, bots } = await import("../src/store.js");
  const { submitUserMessage, inQueue } = await import("../src/agent/loop.js");
  try {
    useGateway(g.port);
    const bot = bots.create(owner.id, { name: "Qwen outils", model: qp.QWEN_PRIVATE_REF });
    const text = "Cherche dans ta mémoire ce que tu sais sur le carton.";
    rows.append(bot, { kind: "message", role: "user", text });
    submitUserMessage(bot, text);
    await inQueue(bot.id, async () => {});
    const list = rows.list(bot.id, bot.generation);
    assert.ok(list.some((r) => r.body.kind === "step" && r.body.tool === "memory_search" && r.body.status === "done"),
      `the call ran through the loop: ${JSON.stringify(list.map((r) => r.body.kind))}`);
    const replies = list.flatMap(({ body }) => body.kind === "message" && body.role === "assistant" && !body.page ? [body.text] : []);
    assert.ok(replies.some((t) => t.includes("rien trouvé")), JSON.stringify(replies));
    assert.ok(!replies.some((t) => t.includes("<tool_call>")), "no protocol in the chat");
    assert.equal(g.bodies.length, 2, "one call to ask, one with the result");
    assert.ok(g.bodies[1].messages.some((m: any) => m.content.startsWith("<tool_response>\nmemory_search:")));
    assert.match(g.bodies[0].messages[0].content, /# Tools/);
  } finally { g.server.close(); qp._setQwenEnv(null); }
});
