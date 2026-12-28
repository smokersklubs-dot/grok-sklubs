import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

// Apps that are slow, briefly down, restarted or gone (connectors.ts, saved tool lists): a bot keeps its app's tools
// while the app is slow or briefly down, the first call reconnects, a forgotten session is renewed once, a gone app is dropped.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mcpres-"));
process.env.SESSION_SECRET = "mcpres-secret-mcpres-secret-mcpres-s";
process.env.NO_SCHEDULER = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

let mode: "ok" | "slow" | "down" | "gone" = "ok";
let calls = 0;
const sessions = new Map<string, StreamableHTTPServerTransport>();
const local = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  if (mode === "gone") { res.statusCode = 410; res.end(); return; }
  if (mode === "down") { res.statusCode = 503; res.end(); return; }
  if (mode === "slow" && body?.method === "initialize") await new Promise((r) => setTimeout(r, 3_500));
  const sid = req.headers["mcp-session-id"] as string | undefined;
  if (sid) {
    const t = sessions.get(sid);
    if (!t) { res.statusCode = 404; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null })); return; }
    await t.handleRequest(req, res, body);
    return;
  }
  const mcp = new McpServer({ name: "notes", version: "1.0.0" });
  mcp.registerTool("list_notes", { description: "List notes", inputSchema: {} }, async () => { calls++; return { content: [{ type: "text", text: "a note" }] }; });
  const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized: (id) => { sessions.set(id, transport); } });
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const MCP = `http://127.0.0.1:${(local.address() as { port: number }).port}/mcp`;
after(async () => { const { connectors } = await import("../src/connectors.js"); await connectors.closeAll(); local.closeAllConnections(); local.close(); });

const { api } = await import("../src/routes.js");
const { connectors, savedTools, sessionLost } = await import("../src/connectors.js");
const { rowScope } = await import("../src/store.js");
const { StreamableHTTPError } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
const me = (await call("GET", "/me")).json.user;
const bot = (await call("GET", "/bots")).json.bots[0];
const toolsOf = () => rowScope.run({ botId: bot.id, thread: 0 }, () => connectors.toolsFor(me.id)).then((l) => l.map((t) => t.remoteName));

test("session lost: only a 404, or a 400 naming the session", () => {
  assert.equal(sessionLost(new StreamableHTTPError(404, "Session not found")), true);
  assert.equal(sessionLost(new StreamableHTTPError(400, "Bad Request: No valid session ID provided")), true);
  assert.equal(sessionLost(new StreamableHTTPError(400, "bad arguments")), false);
  assert.equal(sessionLost(new StreamableHTTPError(500, "session")), false);
  assert.equal(sessionLost(new Error("Session not found")), false);
});

test("saved tools: a slow app after a restart, a restarted app, an app briefly down, a gone app", async () => {
  const app = (await call("POST", "/connectors", { name: "Notes", url: MCP })).json.connector;
  assert.equal(app.status, "ready");
  assert.deepEqual(savedTools(app.id).map((t) => t.name), ["list_notes"], "the tool list is saved");

  // A fresh start with a slow app: the turn gets the saved tools in about 2 s instead of waiting, and the call waits for it.
  await connectors.closeAll();
  mode = "slow";
  let t0 = Date.now();
  assert.deepEqual(await toolsOf(), ["list_notes"]);
  assert.ok(Date.now() - t0 < 3_300, `did not wait for the slow app (${Date.now() - t0} ms)`);
  assert.match((await connectors.call(app.id, "list_notes", {}, bot.id)).text, /a note/);
  mode = "ok";

  // The app restarted and forgot the session: one new session, one retry, the tool runs once.
  sessions.clear();
  const before = calls;
  assert.match((await connectors.call(app.id, "list_notes", {}, bot.id)).text, /a note/);
  assert.equal(calls - before, 1);

  // Down at start: the saved tools stay offered; once it is back, the first call reconnects at once (no one-minute pause).
  await connectors.closeAll();
  mode = "down";
  assert.deepEqual(await toolsOf(), ["list_notes"]);
  mode = "ok";
  t0 = Date.now();
  assert.match((await connectors.call(app.id, "list_notes", {}, bot.id)).text, /a note/);

  // Gone (410 at its address): no saved tools are offered.
  await connectors.closeAll();
  mode = "gone";
  await toolsOf();
  assert.deepEqual(await toolsOf(), []);
  mode = "ok";
});
