// A page, a feed or a service's answer comes from an address someone chose: it is read up to a limit, counted once
// decompressed, and its download stops there. A page that is longer is read from its beginning, and the bot is told so.
//
//   cd server && npx tsx --test test/outside-pages-size.test.ts
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dir = mkdtempSync(join(tmpdir(), "sklubot-outside-size-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-outside-size", NO_SCHEDULER: "1", COMPUTER: "browser", ALLOW_PRIVATE_FETCH: "1", ALLOW_HTTP: "1", DEFAULT_MODEL: "demo:demo" });

// A small local site. /plain sends 60 MB, as fast as they are read; /packed the same, compressed (a few kB on the wire); /open
// never ends; /long and /event send 130 MB in one piece without an end of line, or as the events of a model's answer. Nothing
// is announced (no content-length).
const MB = 1_000_000, TOTAL = 60 * MB, piece = Buffer.from("<p>mot </p>".repeat(6_000)), packed = gzipSync(Buffer.from("<p>mot </p>".repeat(Math.ceil(MB / 11))));
const event = Buffer.from(`data: ${JSON.stringify({ choices: [{ delta: { content: "mot ".repeat(16_000) } }] })}\n\n`), LONG = 130 * MB;
let sent = 0, closedEarly = 0;
const site = createServer((req, res) => {
  const [, kind, type = "html"] = (req.url ?? "/").split("?")[0].split("/");
  const mime = { html: "text/html; charset=utf-8", json: "application/json", md: "text/markdown", sse: "text/event-stream" }[type.replace(/^.*\./, "")] ?? "text/html";
  if (kind === "small") { res.writeHead(200, { "content-type": mime }); return void res.end("<h1>Une page</h1><p>Deux mots é.</p>"); }
  res.writeHead(200, { "content-type": mime, ...(kind === "packed" || kind === "open" ? { "content-encoding": "gzip" } : {}) });
  res.on("close", () => { if (!res.writableFinished) closedEarly++; });
  if (kind === "open") return void res.write(packed);
  if (kind === "long" || kind === "event") return void send(res, kind === "long" ? piece : event, kind === "long" ? piece.length : event.length, LONG);
  void send(res, kind === "packed" ? packed : piece, kind === "packed" ? MB : piece.length);
});
async function send(res: ServerResponse, part: Buffer, worth: number, total = TOTAL) {
  for (let done = 0; done < total && !res.destroyed; done += worth) { sent += worth; if (!res.write(part)) await new Promise<void>((go) => { res.once("drain", go); res.once("close", go); }); }
  res.end();
}
await new Promise<void>((go) => site.listen(0, "127.0.0.1", () => go()));
const at = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
beforeEach(() => { sent = 0; closedEarly = 0; });
after(() => { site.closeAllConnections(); site.close(); rmSync(dir, { recursive: true, force: true }); });

const { guardedFetch } = await import("../src/net.js");
const { ANSWER_BYTES, boundedAnswer, decodedPage, firstBytes, firstJson, firstText, PAGE_BYTES } = await import("../src/textdecode.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { bots, users, vault } = await import("../src/store.js");
const { seal } = await import("../src/auth.js");
const { routines } = await import("../src/routines.js");
const { checkWatch, inputsFingerprint } = await import("../src/scheduler.js");
const { liveCheck } = await import("../src/agent/livecheck.js");
const { fetchSkillMarkdown } = await import("../src/agent/tools-team.js");
const { remoteAgents } = await import("../src/remoteagents.js");
const { fetchModels } = await import("../src/apimodels.js");
const { getJson } = await import("../src/researchsources.js");
const { connectWithFallback, fetchForConnector } = await import("../src/mcptransport.js");
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");

const owner = users.create("taille@example.test", "Léa", "x", "fr"), bot = bots.create(owner.id, { name: "Lecteur", autonomy: "balanced" });
const ctx = () => ({ bot: bots.byId(bot.id)!, user: owner, depth: 0, signal: new AbortController().signal }) as never;
const run = async (name: string, args: Record<string, unknown>) => { const out = await builtinTools().find((t) => t.spec.name === name)!.run(args, ctx()); return { ...out, said: typeof out.content === "string" ? out.content : JSON.stringify(out.content) }; };
/** The site was left before it had sent much more than the limit (what waits in the sockets is counted as sent). */
const left = (limit: number) => { assert.ok(sent <= limit + 12 * MB, `${sent} bytes were sent`); };

test("the bot's page reader keeps the beginning of a page that is too long, and says so", async () => {
  const plain = await run("web_fetch", { url: `${at}/plain/html` });
  left(10 * MB);
  assert.match(plain.said, /^Status 200/);
  assert.match(plain.said, /only its first 10 MB were read/);
  assert.match(plain.said, /mot/);
  const zipped = await run("web_fetch", { url: `${at}/packed/html` });
  assert.match(zipped.said, /only its first 10 MB were read/, "counted once decompressed");
  const small = await run("web_fetch", { url: `${at}/small/html` });
  assert.equal(small.said, "Status 200\n\n# Une page\n\nDeux mots é.", "an ordinary page is read as before");
});

test("the site's own Markdown and its index: their beginning only", async () => {
  await run("web_fetch", { url: `${at}/plain/page.html`, markdown_copy: true });
  left(11 * MB);
});

test("a watched page and a routine's address: their beginning only, the same fingerprint each time", async () => {
  const r = routines.create(bot.id, { name: "Prix", prompt: "x", trigger: "watch", schedule: "", timezone: "UTC", watch: { kind: "url", target: `${at}/plain/html`, everyMin: 5 } });
  assert.equal(await checkWatch(r), false);
  left(10 * MB);
  assert.equal(await checkWatch(routines.byId(r.id)!), false, "nothing changed");
  sent = 0;
  assert.match(String(await inputsFingerprint({ rawInputs: [{ kind: "url", url: `${at}/plain/html` }] } as never)), /^[0-9a-f]{64}$/);
  left(10 * MB);
});

test("the check of a delivered page, a skill, another agent's card, a model list, a public source", async () => {
  const READERS: [string, () => Promise<unknown>][] = [
    ["delivered page", () => liveCheck([`${at}/plain/html`])],
    ["skill", () => fetchSkillMarkdown(`${at}/plain/skill.md`, new AbortController().signal)],
    ["agent card", () => remoteAgents.addA2A(owner.id, { url: `${at}/plain/card.json` })],
    ["models", () => fetchModels(owner.id, `${at}/plain`, null, "test-only-key")],
    ["source", () => getJson(`${at}/plain/list.json`, new AbortController().signal)],
  ];
  for (const [who, read] of READERS) { sent = 0; await read().catch(() => null); assert.ok(sent > 0, `${who} asked the site`); assert.ok(sent <= 22 * MB, `${who}: ${sent} bytes were sent`); }
});

test("an answer read with a secret: its beginning only", async () => {
  vault.create(owner.id, { name: "Clé du site", kind: "secret", site: "", username: "", note: "", hosts: ["127.0.0.1"], passwordEnc: seal("valeur-de-test-0123456789") } as never);
  const out = await run("secret_use", { secret: "Clé du site", url: `${at}/plain/list.json` });
  assert.match(out.said, /^Status 200/);
  left(10 * MB);
});

test("an app and a model given by their address: an answer without an end is left at the limit of a service's answer", async () => {
  const client = () => new Client({ name: "essai", version: "1" }, { capabilities: {} });
  await assert.rejects(connectWithFallback(client, new URL(`${at}/long/json`), { fetch: fetchForConnector("aucun") }));
  left(ANSWER_BYTES);
  for (const kind of ["long", "event"]) {
    sent = 0;
    const model = new OpenAiCompatProvider({ id: "essai", label: "Essai", models: ["m"], baseUrl: `${at}/${kind}/sse`, apiKeyEnv: "", apiKey: () => "test-only-key", fetch: (url, init) => guardedFetch(url, init) });
    await assert.rejects(model.runTurn({ model: "m", system: "", tools: [], messages: [{ role: "user", content: [{ type: "text", text: "bonjour" }] }] } as never), /too long/, kind);
    left(kind === "long" ? ANSWER_BYTES : PAGE_BYTES);
  }
});

test("an answer handed to another reader: whole up to the limit, broken off after it; the events of a lasting stream are counted one by one", async () => {
  const of = (parts: string[], type = "application/json") => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { status: 201, headers: { "content-type": type, "x-a": "b" } });
  const same = boundedAnswer(of(["12", "345"]), 5);
  assert.deepEqual([same.status, same.headers.get("x-a"), await same.text()], [201, "b", "12345"]);
  await assert.rejects(boundedAnswer(of(["12", "3456"]), 5).text(), /too long/);
  for (const end of ["\n\n", "\r\n\r\n", "\r\r"]) {
    const events = `data: 1234${end}`.repeat(50), cut = events.match(/[\s\S]{1,7}/g)!;
    assert.equal(await boundedAnswer(of(cut, "text/event-stream; charset=utf-8"), 30).text(), events, JSON.stringify(end));
    await assert.rejects(boundedAnswer(of([...cut, "data: ", "x".repeat(40)], "text/event-stream"), 30).text(), /too long/, JSON.stringify(end));
  }
  await assert.rejects(boundedAnswer(of(Array(20).fill("data: 1\n"), "text/event-stream"), 30).text(), /too long/, "an event that never ends");
  const empty = new Response(null, { status: 204 });
  assert.equal(boundedAnswer(empty), empty);
  const left = boundedAnswer(await guardedFetch(`${at}/open/html`, { signal: AbortSignal.timeout(20_000) })), reader = left.body!.getReader();
  assert.equal(left.url, `${at}/open/html`);
  await reader.read(); await reader.cancel();
  for (let n = 0; n < 40 && !closedEarly; n++) await new Promise((go) => setTimeout(go, 50));
  assert.equal(closedEarly, 1, "leaving it closes the connection");
});

test("leaving a compressed answer closes its connection", async () => {
  const res = await guardedFetch(`${at}/open/html`, { signal: AbortSignal.timeout(20_000) });
  const reader = res.body!.getReader();
  await reader.read();
  await reader.cancel();
  for (let n = 0; n < 40 && !closedEarly; n++) await new Promise((go) => setTimeout(go, 50));
  assert.equal(closedEarly, 1);
});

test("the shared reading: the first bytes once decompressed, then the download stops; a short answer as text and JSON", async () => {
  const start = await firstBytes(await guardedFetch(`${at}/plain/html`), 100_000);
  assert.equal(start.length, 100_000);
  left(MB);
  assert.deepEqual(start.subarray(0, 60_000), piece.subarray(0, 60_000));
  assert.equal((await firstBytes(await guardedFetch(`${at}/packed/html`))).length, PAGE_BYTES);
  assert.ok(ANSWER_BYTES > PAGE_BYTES);
  // Less than the limit: the same as text() and json(), a byte order mark included.
  const json = "\ufeff{\"mot\":\"é\"}";
  assert.equal(await firstText(new Response(json)), await new Response(json).text());
  assert.deepEqual(await firstJson(new Response(json)), await new Response(json).json());
  assert.equal((await firstBytes(new Response("12345"), 5)).toString(), "12345");
  assert.equal((await firstBytes(new Response("12345"), 3)).toString(), "123");
  await assert.rejects(firstJson(new Response("[1,2,3]"), 4), SyntaxError, "an answer that is too long is not complete: refused");
  await assert.rejects(firstBytes(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); }, pull(c) { c.error(new Error("connection lost")); } }))), /connection lost/, "a broken download is still an error");
});

test("a page in its own encoding is still read whole", async () => {
  const latin = Buffer.from("<meta charset=\"iso-8859-1\"><p>café</p>", "latin1");
  assert.deepEqual(await decodedPage(new Response(latin, { headers: { "content-type": "text/html" } })), { text: "<meta charset=\"iso-8859-1\"><p>café</p>", cut: false });
  assert.deepEqual(await decodedPage(new Response(null, { headers: { "content-type": "text/html" } })), { text: "", cut: false });
});
