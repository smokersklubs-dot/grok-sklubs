import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

/**
 * ART-04 end to end, with a local qualification MCP server and a scripted model (no paid call, no outside network):
 * a request from an artifact preview goes through the real message route and the native engine, and the model is
 * offered ONLY the chosen connector's tools ("connect"), or no tool at all ("ask"). An unknown app is refused before
 * any turn. An ordinary chat message, as a control, still sees the bot's other tools.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art04-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.ALLOW_PRIVATE_FETCH = "1"; // the qualification MCP servers listen on this machine
for (const k of ["HOSTED_MODE", "PAGES_ORIGIN", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

function mcpServer(name: string, tools: string[]) {
  return createServer(async (req, res) => {
    const mcp = new McpServer({ name, version: "1.0.0" });
    for (const t of tools) mcp.registerTool(t, { description: t, inputSchema: {} }, async () => ({ content: [{ type: "text", text: `${t} ok` }] }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcp.connect(transport);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    await transport.handleRequest(req, res, chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined);
  });
}
const listen = (s: ReturnType<typeof createServer>) => new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as { port: number }).port)));
const notes = mcpServer("notes", ["list_notes", "delete_note"]);
const mail = mcpServer("mail", ["send_mail"]);
const notesPort = await listen(notes), mailPort = await listen(mail);

const { registerProvider } = await import("../src/llm/index.js");
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
const turns: { tools: string[]; text: string }[] = [];
const scripted: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    turns.push({ tools: req.tools.map((t) => t.name), text: JSON.stringify(last?.content ?? "") });
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 }, model: req.model };
  },
};
registerProvider(scripted);

const { api } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { pageVersions } = await import("../src/pagefiles.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { connectors } = await import("../src/connectors.js");
const { initComputer, closeAllDesktops } = await import("../src/computer.js");
await initComputer();
after(async () => {
  await closeAllDesktops();
  await connectors.closeAll();
  for (const s of [notes, mail]) { s.closeAllConnections(); s.close(); }
});

const send = async (cookie: string, botId: string, data: Record<string, unknown>) => {
  const r = await api.request(`/bots/${botId}/messages`, { method: "POST", headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: JSON.stringify(data) });
  return { status: r.status, text: await r.text() };
};
async function nextTurn(before: number) {
  for (let i = 0; i < 200 && turns.length <= before; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(turns.length > before, "the native engine ran a model turn");
  return turns[before];
}

test("ART-04: a preview's connect request reaches the engine with only the chosen MCP app's tools", async () => {
  const user = users.create("owner@example.test", "Owner", "unused-test-hash", "en");
  const bot = bots.create(user.id, { name: "Quotes" });
  const cookie = `${SESSION_COOKIE}=${createSession(user.id).token}`;
  for (const [name, port] of [["Notes", notesPort], ["Mail", mailPort]] as const) {
    const added = await connectors.add(user.id, name, `http://127.0.0.1:${port}/mcp`);
    assert.equal(added.status, "ready", `${name} connector ready`);
  }
  const r = publishPage({ name: "artifact-quotes", title: "Quotes (fictitious)", html: "<h1>Quotes</h1>", visibility: "private" }, { user, bot }, true);
  assert.ok(!r.isError, r.content);
  const page = pages.forPath(bot.id, "artifacts/artifact-quotes.html", origin)!;
  const version = pageVersions.list(bot.id, page.path)[0].id;
  const base = { artifact: page.token, artifactVersion: version };

  // Control: an ordinary chat message sees both connectors and the bot's built-in tools.
  let n = turns.length;
  assert.equal((await send(cookie, bot.id, { text: "Hello", clientKey: "plainmsg01" })).status, 200);
  const plain = await nextTurn(n);
  assert.ok(plain.tools.some((t) => t.startsWith("app_notes__")) && plain.tools.some((t) => t.startsWith("app_mail__")), `control sees both apps: ${plain.tools.join(",")}`);
  assert.ok(plain.tools.some((t) => !t.startsWith("app_")), "control sees built-in tools");

  // connect: only the Notes connector's tools, nothing built in, not the Mail app.
  n = turns.length;
  const c1 = await send(cookie, bot.id, { ...base, artifactAction: "connect", artifactApp: "Notes", text: "[Atelier] @Notes List my notes", clientKey: "connect0001" });
  assert.equal(c1.status, 200, c1.text);
  const scoped = await nextTurn(n);
  assert.ok(scoped.tools.length > 0, "the chosen app's tools are offered");
  assert.deepEqual(scoped.tools.filter((t) => !t.startsWith("app_notes__")), [], `only Notes tools: ${scoped.tools.join(",")}`);
  assert.match(scoped.text, /Use only the requested connected app/);

  // ask: text only, no tool at all.
  n = turns.length;
  const a1 = await send(cookie, bot.id, { ...base, artifactAction: "ask", text: "[Atelier] Summarize the quotes", clientKey: "askreq0001" });
  assert.equal(a1.status, 200, a1.text);
  const asked = await nextTurn(n);
  assert.deepEqual(asked.tools, [], "ask offers no tool");

  // An unknown app, or a request for an old version, starts no turn.
  n = turns.length;
  assert.equal((await send(cookie, bot.id, { ...base, artifactAction: "connect", artifactApp: "Drive", text: "[Atelier] @Drive List", clientKey: "connect0002" })).status, 403);
  assert.equal((await send(cookie, bot.id, { ...base, artifactVersion: version + 99, artifactAction: "ask", text: "[Atelier] Hi", clientKey: "askreq0002" })).status, 409);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(turns.length, n, "refused requests never reach the model");
});
