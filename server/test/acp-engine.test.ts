import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// ACP engines (agent/acpengine.ts): a bot on `acp:<agent>` runs an external ACP agent in its computer;
// Sklubot is the ACP client (initialize → session/new with our MCP server over HTTP → session/prompt),
// permission requests are answered by tool KIND (read allowed once, execute refused — its commands must go
// through Sklubot's own gated tools), an agent without MCP-over-HTTP stops the turn before any work, and a
// missing binary is reported with its install hint. The fake host plays the agent side in-process.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-acp-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { setEngineHost } = await import("../src/agent/engine.js");
const loop = await import("../src/agent/loop.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Row } from "../src/shared.js";

registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> { req.onText?.("ok"); return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; },
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── The fake ACP agent ──────────────────────────────────────────────────────────────────────────────────────
type Mode = "normal" | "no-http-mcp" | "missing" | "resumable";
let mode: Mode = "normal";
const spawns: { args: string[] }[] = [];
const sessionNews: any[] = [];
const loadCalls: any[] = [];
const promptTexts: string[] = [];
const permissionOutcomes = new Map<number, any>();

setEngineHost({
  ensure: async () => {},
  ready: async () => {},
  awake: () => true,
  kill: async () => {},
  writeFile: async () => {},
  async exec() { return { code: 1, stderr: "exec is not used by ACP turns" }; },
  spawnInteractive(bot: any, args: string[], _env: any, _cwd: string, _signal: AbortSignal, onLine: (line: string) => void) {
    spawns.push({ args });
    const emit = (o: unknown) => onLine(JSON.stringify(o));
    const upd = (update: Record<string, unknown>) => emit({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-acp-1", update } });
    let resolveDone: (v: { code: number | null; stderr: string }) => void = () => {};
    const done = new Promise<{ code: number | null; stderr: string }>((r) => { resolveDone = r; });
    if (mode === "missing") {
      queueMicrotask(() => resolveDone({ code: 127, stderr: "sh: opencode: not found" }));
      return { write: () => {}, close: () => {}, done };
    }
    let closed = false;
    const askPermission = async (id: number, kind: string, title: string, toolCallId: string) => {
      emit({
        jsonrpc: "2.0", id, method: "session/request_permission",
        params: {
          sessionId: "sess-acp-1",
          toolCall: { toolCallId, title, kind },
          options: [
            { optionId: `allow-${id}`, name: "Allow once", kind: "allow_once" },
            { optionId: `reject-${id}`, name: "Reject", kind: "reject_once" },
          ],
        },
      });
      const t0 = Date.now();
      while (Date.now() - t0 < 8000) {
        const got = permissionOutcomes.get(id);
        if (got) return got;
        await sleep(20);
      }
      throw new Error(`no permission answer for ${id}`);
    };
    const runPrompt = async (promptId: number) => {
      upd({ sessionUpdate: "tool_call", toolCallId: "c-read", name: "read_file", title: "Lire les notes", kind: "read", status: "pending" });
      const readOutcome = await askPermission(78, "read", "Lire les notes", "c-read");
      upd({ sessionUpdate: "tool_call_update", toolCallId: "c-read", status: readOutcome?.outcome?.optionId === "allow-78" ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: "notes lues" } }] });
      upd({ sessionUpdate: "tool_call", toolCallId: "c-exec", name: "bash", title: "Exécuter une commande", kind: "execute", status: "pending" });
      await askPermission(77, "execute", "Exécuter une commande", "c-exec");
      upd({ sessionUpdate: "tool_call_update", toolCallId: "c-exec", status: "completed" });
      upd({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Réponse ACP." } });
      emit({ jsonrpc: "2.0", id: promptId, result: { stopReason: "end_turn" } });
    };
    return {
      write: (text: string) => {
        let m: any;
        try { m = JSON.parse(text); } catch { return; }
        if (typeof m?.id === "number" && m.result !== undefined && (m.id === 77 || m.id === 78)) {
          permissionOutcomes.set(m.id, m.result);
          return;
        }
        if (m.method === "initialize") {
          emit({
            jsonrpc: "2.0", id: m.id,
            result: { protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: mode !== "no-http-mcp" }, loadSession: mode === "resumable" }, authMethods: [] },
          });
        } else if (m.method === "session/new") {
          sessionNews.push(m.params);
          emit({ jsonrpc: "2.0", id: m.id, result: { sessionId: "sess-acp-1" } });
        } else if (m.method === "session/load") {
          loadCalls.push(m.params);
          upd({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "ancienne question" } });
          upd({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ancienne réponse" } });
          emit({ jsonrpc: "2.0", id: m.id, result: {} });
        } else if (m.method === "session/prompt") {
          promptTexts.push(String(m.params?.prompt?.[0]?.text ?? ""));
          void runPrompt(m.id);
        }
        // session/cancel and anything else: noted, ignored.
      },
      close: () => {
        if (closed) return;
        closed = true;
        resolveDone({ code: 0, stderr: "" });
      },
      done,
    };
  },
});
after(() => setEngineHost(null));

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 600): Promise<T> {
  for (let i = 0; i < tries; i++) {
    const v = await probe();
    if (v) return v;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${label}`);
}
const rowsOf = async (id: string): Promise<Row[]> => (await call("GET", `/bots/${id}/rows?limit=500`)).json.rows;
const replies = async (id: string) => (await rowsOf(id)).filter((r) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming).map((r) => (r.body as { text: string }).text);
const notices = async (id: string) => (await rowsOf(id)).filter((r) => r.body.kind === "notice").map((r) => (r.body as { text: string }).text);
const idle = (id: string) => until(() => !loop.isBusy(id), "idle");
async function acpBot(name: string): Promise<Bot> {
  const bot: Bot = (await call("POST", "/bots", { name })).json.bot;
  const patched = await call("PATCH", `/bots/${bot.id}`, { model: "acp:opencode", fallbackModels: [] });
  assert.equal(patched.status, 200, patched.text);
  return bot;
}
const say = (id: string, text: string) => call("POST", `/bots/${id}/messages`, { text });

test("setup: a French owner account", async () => {
  const r = await call("POST", "/auth/signup", { email: "acp@example.com", password: "password-123", locale: "fr" });
  assert.ok(r.json?.user?.id, r.text);
});

test("a full ACP turn: session with our MCP server, read allowed once, execute refused, reply streamed", async () => {
  const bot = await acpBot("Agent ACP");
  permissionOutcomes.clear();
  await say(bot.id, "Bonjour agent ACP");
  await until(async () => (await replies(bot.id)).some((t) => t.includes("Réponse ACP.")), "the ACP reply");
  await idle(bot.id);
  assert.deepEqual(spawns.at(-1)?.args, ["opencode", "acp"], "the registered command was spawned");
  assert.equal(sessionNews.length >= 1, true);
  const server = sessionNews.at(-1).mcpServers[0];
  assert.equal(server.type, "http");
  assert.match(server.url, /\/mcp\//);
  assert.equal(server.headers[0].name, "Authorization");
  assert.match(server.headers[0].value, /^Bearer [0-9a-f]{64}$/);
  assert.equal(permissionOutcomes.get(78)?.outcome?.optionId, "allow-78", "a read is allowed once");
  assert.equal(permissionOutcomes.get(77)?.outcome?.optionId, "reject-77", "an execute is refused (it goes through Sklubot's shell tool instead)");
  assert.deepEqual(await notices(bot.id), [], "no failure notice on a clean turn");
});

test("without MCP over HTTP the turn stops before any work (tools-missing rule)", async () => {
  mode = "no-http-mcp";
  try {
    const bot = await acpBot("Sans MCP");
    await say(bot.id, "travaille");
    await until(async () => (await notices(bot.id)).some((t) => t.includes("ne peuvent pas rejoindre")), "the tools-missing notice");
    await idle(bot.id);
    assert.deepEqual(await replies(bot.id), [], "the agent never spoke");
  } finally {
    mode = "normal";
  }
});

test("resumable agent: the second turn loads the saved session, replay never reaches the chat, no history re-sent", async () => {
  mode = "resumable";
  try {
    const bot = await acpBot("Reprenable");
    loadCalls.length = 0;
    promptTexts.length = 0;
    const newsBefore = sessionNews.length;
    await say(bot.id, "premier tour");
    await until(async () => (await replies(bot.id)).filter((t) => t.includes("Réponse ACP.")).length >= 1, "first reply");
    await idle(bot.id);
    assert.equal(sessionNews.length, newsBefore + 1, "the first turn created a session");
    await say(bot.id, "deuxième tour");
    await until(async () => (await replies(bot.id)).filter((t) => t.includes("Réponse ACP.")).length >= 2, "second reply");
    await idle(bot.id);
    assert.equal(loadCalls.length, 1, "the second turn loaded the saved session");
    assert.equal(loadCalls[0].sessionId, "sess-acp-1");
    assert.equal(sessionNews.length, newsBefore + 1, "no new session was created");
    const all = await replies(bot.id);
    assert.ok(!all.some((t) => t.includes("ancienne réponse")), "the load replay never reached the transcript");
    assert.ok(!promptTexts.at(-1)?.includes("Conversation so far"), "a resumed turn does not re-send history");
    assert.ok(promptTexts.at(-1)?.includes("deuxième tour"));
  } finally {
    mode = "normal";
  }
});

test("a missing agent binary is reported with its install hint", async () => {
  mode = "missing";
  try {
    const bot = await acpBot("Absent");
    await say(bot.id, "travaille");
    await until(async () => (await notices(bot.id)).some((t) => t.includes("n'est pas installé")), "the not-installed notice");
    await idle(bot.id);
    assert.ok((await notices(bot.id)).some((t) => t.includes("opencode-ai")), "the install hint is in the notice");
  } finally {
    mode = "normal";
  }
});
