import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { after, test } from "node:test";

// Mission § 7 (robustness), on an isolated install (its own DATA_DIR, fake services on 127.0.0.1):
//  3. untrusted content: a JSON body nested hundreds of thousands deep, a zip whose entries lie about their size;
//  4. a paid generation whose connection is cut after the request left: the outcome is unknown (the service may have
//     made and billed it) — it is never said "nothing charged", never tried again on its own (nor on another paid
//     provider), and the user gets the « did it go through? » card (executions.ts), as for any outside action.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-s7-limits-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.RETRY_BASE_MS = "5";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "OPENAI_API_KEY", "VIDEO_PROVIDER", "VIDEO_API_KEY", "VIDEO_XAI_API_KEY"]) delete process.env[k];

/** A picture service and two video services that take the request, then drop the connection without answering. */
const hits: string[] = [];
const local = createServer((req: IncomingMessage, res: ServerResponse) => {
  let raw = "";
  req.on("data", (d) => { raw += d; });
  req.on("end", () => {
    hits.push(`${req.method} ${req.url}`);
    if (req.url === "/img/v1/images/generations" || req.url === "/xai/v1/videos/generations") { res.socket?.destroy(); return; }
    // The second video provider would succeed: it must never be reached after the first one's unknown outcome.
    if (req.url?.startsWith("/gemini/")) { res.writeHead(500).end("{}"); return; }
    res.writeHead(404).end("{}");
  });
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(local.address() as { port: number }).port}`;
after(() => { local.closeAllConnections(); local.close(); });
process.env.IMAGE_API_KEY = "img-key-s7";
process.env.IMAGE_BASE_URL = `${base}/img/v1`;
process.env.XAI_API_KEY = "xai-key-s7";
process.env.XAI_BASE_URL = `${base}/xai/v1`;
process.env.GEMINI_API_KEY = "gemini-key-s7";
process.env.GEMINI_BASE_URL = `${base}/gemini`;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
// A route that fails unexpectedly, added before the first request (Hono builds its matcher then).
api.get("/s7-unexpected", () => { throw new Error("s7 unexpected failure"); });
const { readZip } = await import("../src/projectimport.js");
const { q } = await import("../src/db.js");
import type { Block, LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Card, Row } from "../src/shared.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
/** Scripted model: "call T {json}" → one tool, then it repeats what the tool said. */
const scripted: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const result = last.content.find((b) => b.type === "tool_result");
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    let content: Block[];
    if (result && result.type === "tool_result") content = [{ type: "text", text: `Tool said: ${result.content.map((c) => (c.type === "text" ? c.text : "")).join(" ")}` }];
    else {
      const m = /call (\w+) (\{[^\n]*\})/.exec(said);
      content = m ? [{ type: "tool_use", id: `call_${Math.random().toString(36).slice(2, 8)}`, name: m[1], input: JSON.parse(m[2]) }] : [{ type: "text", text: "ok" }];
    }
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: "script-1", usage };
  },
};
registerProvider(scripted);

let cookie = "";
async function call(method: string, url: string, body?: unknown, raw?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie, origin: "https://sklubot.example", host: "sklubot.example" }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const rowsOf = async (botId: string): Promise<Row[]> => (await call("GET", `/bots/${botId}/rows?limit=500`)).json.rows;
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 1600; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const cards = (list: Row[], type: Card["type"]) => list.filter((r) => r.body.kind === "card" && r.body.card.type === type).map((r) => (r.body as { card: Card }).card);
const idle = (bot: Bot) => until(async () => { const r = await call("GET", "/bots"); const l = r.json.live?.[bot.id]; return !l?.running && !l?.awaiting; }, "bot idle");
async function fresh(name: string): Promise<Bot> {
  const b = (await call("POST", "/bots", { name })).json.bot as Bot;
  return (await call("PATCH", `/bots/${b.id}`, { model: "script:script-1" })).json.bot as Bot;
}
/** Says yes to every approval card of the bot until it is idle (the price card of a paid generation, consent…). */
async function allowAll(bot: Bot) {
  for (let i = 0; i < 1600; i++) {
    const pend = cards(await rowsOf(bot.id), "approval").filter((c) => c.type === "approval" && c.status === "pending") as Extract<Card, { type: "approval" }>[];
    for (const c of pend) await call("POST", `/approvals/${c.approvalId}`, { decision: "allow" });
    const l = (await call("GET", "/bots")).json.live?.[bot.id];
    if (!pend.length && !l?.running && !l?.awaiting) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out answering the cards");
}
const history = (botId: string) => q.all<{ content: string }>("SELECT content FROM history WHERE bot_id = ?", botId).map((r) => r.content).join("\n");

test("setup: an account", async () => {
  const r = await call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "mot-de-passe-test", locale: "fr" });
  assert.equal(r.status, 200, r.text);
});

test("a JSON body nested 200,000 deep is a clear 400 on every kind of route, never a 500 (and the server goes on)", async () => {
  const bot = await fresh("Profonde");
  const deep = "[".repeat(200_000) + "]".repeat(200_000);
  const raw = `{"text":${deep},"name":${deep}}`;
  for (const [m, u] of [["POST", `/bots/${bot.id}/messages`], ["POST", "/bots"], ["PATCH", `/bots/${bot.id}`], ["PUT", "/prefs"], ["POST", "/auth/login"]] as const) {
    const r = await call(m, u, undefined, raw);
    assert.equal(r.status, 400, `${m} ${u}: ${r.status} ${r.text.slice(0, 200)}`);
    assert.match(r.json.error, /nested too deeply/i);
    assert.equal(r.json.code, "bad_request");
  }
  // Ordinary nesting is untouched.
  const ok = await call("PATCH", `/bots/${bot.id}`, { description: "Une bot normale", extra: { a: { b: { c: [1, [2, [3]]] } } } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await call("GET", "/bots")).status, 200, "the server still answers");
});

test("an unexpected error is a 500 with its own code, told apart from a refusal (400 bad_request, 413 too long)", async () => {
  const boom = await call("GET", "/s7-unexpected");
  assert.equal(boom.status, 500);
  assert.equal(boom.json.code, "server_error");
  assert.doesNotMatch(boom.text, /s7 unexpected failure/, "the inside of the error stays in the log");
  const bot = await fresh("Bavarde");
  const long = await call("POST", `/bots/${bot.id}/messages`, { text: "x".repeat(100_001) });
  assert.equal(long.status, 413, "a message over 100,000 characters is refused, in words");
  assert.match(long.json.error, /too long|trop long/, "in the account's language");
  assert.notEqual(long.json.code, "server_error");
});

/** A zip whose central directory says each entry is 1 byte, while each one inflates to ~1 MB. */
function lyingZip(entries: number, realBytes: number): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (let i = 0; i < entries; i++) {
    const name = Buffer.from(`skills/s${i}/SKILL.md`);
    const data = deflateRawSync(Buffer.concat([Buffer.from(`---\nname: s${i}\n---\n`), Buffer.alloc(realBytes - 20, 0x61)]));
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(1, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(1, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, name, data);
    central.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries, 8); end.writeUInt16LE(entries, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

test("a zip bomb whose entries lie about their size is refused by what they really inflate to, not what they say", async () => {
  const bomb = lyingZip(40, 900_000); // 40 × 0.9 MB = 36 MB once inflated, ~40 KB on the wire, 40 bytes "declared"
  assert.ok(bomb.length < 200_000, `small on the wire (${bomb.length} bytes)`);
  assert.throws(() => readZip(bomb), /too large/, "36 MB really inflated: over the 5 MB limit");
  // The same through the route (« Importer un projet »): a refusal in words, nothing kept.
  const r = await call("POST", "/import/project/preview", { zip: bomb.toString("base64") });
  assert.equal(r.status, 400, r.text.slice(0, 200));
  assert.match(r.json.error, /too large/);
  // An honest small zip still reads.
  assert.equal(readZip(lyingZip(2, 1000)).length, 2);
});

test("a paid picture whose connection is cut after the request left: outcome unknown, never « nothing charged », the card, no second call", async () => {
  const bot = await fresh("Peintre");
  const before = hits.filter((h) => h.startsWith("POST /img/")).length;
  await call("POST", `/bots/${bot.id}/messages`, { text: `call image_generate {"prompt":"un phare au crépuscule","engine":"paid","user_quote":"fais une image de phare"}` });
  await allowAll(bot);
  await idle(bot);
  assert.equal(hits.filter((h) => h.startsWith("POST /img/")).length - before, 1, "the service was called once, never again");
  const card = cards(await rowsOf(bot.id), "uncertain")[0] as Extract<Card, { type: "uncertain" }> | undefined;
  assert.ok(card, "the « did it go through? » card is in the chat");
  assert.equal(card.status, "pending");
  const h = history(bot.id);
  assert.match(h, /outcome is UNKNOWN/);
  assert.doesNotMatch(h, /nothing (was )?charged/i, "never told that nothing was charged");
  // The money stays counted as possibly spent (never released), and the call is no longer « in progress »: the card's
  // « Retry » can make it again (a stale "in progress" would answer "still being made" for ever).
  const spend = q.get<{ status: string; reserved_micros: number }>("SELECT status, reserved_micros FROM tool_spend WHERE bot_id = ? AND tool = 'image' ORDER BY created_at DESC LIMIT 1", bot.id);
  assert.equal(spend?.status, "uncertain");
  assert.ok((spend?.reserved_micros ?? 0) > 0);
  const recent = (await call("GET", `/thirdparty?bot=${bot.id}`)).json;
  const line = (recent.spend ?? recent).recent?.find((x: { tool: string }) => x.tool === "image");
  assert.ok(line && line.usd > 0 && line.status === "uncertain", `shown as possibly spent: ${JSON.stringify(recent).slice(0, 300)}`);
});

test("a paid video cut off the same way is not sent to the next paid provider (it could be billed twice)", async () => {
  const bot = await fresh("Cinéaste");
  const xai = () => hits.filter((h) => h === "POST /xai/v1/videos/generations").length;
  const gem = () => hits.filter((h) => h.startsWith("POST /gemini/")).length;
  const [x0, g0] = [xai(), gem()];
  await call("POST", `/bots/${bot.id}/messages`, { text: `call video_generate {"prompt":"un phare dans la tempête","engine":"paid","user_quote":"fais une vidéo de phare"}` });
  await allowAll(bot);
  await idle(bot);
  assert.equal(xai() - x0, 1, "the first provider got the request once");
  assert.equal(gem() - g0, 0, "the second paid provider was never asked to make it again");
  assert.ok(cards(await rowsOf(bot.id), "uncertain").length >= 1, "the « did it go through? » card");
  assert.doesNotMatch(history(bot.id), /Nothing was charged/);
});
