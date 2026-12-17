import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { after, test } from "node:test";

// Mission § 7 (robustness), on the REAL server entry point (src/index.ts, its own process and data folder), with a fake
// « Mon service » (OpenAI-compatible) and a fake Telegram API on 127.0.0.1. One scripted session, two accounts:
//  1. cross-account: B never receives A's events on the event stream, nor opens A's bot's live screen or voice socket;
//  2. secrets (passwords, provider key, vault value, Bot API key, Telegram token, session cookies, SESSION_SECRET) are in
//     no API response and NOWHERE in the server's log, for the whole session, two runs included;
//     sign-out and a revoked Bot API key take effect on the very next request;
//  3. a body over the size limit (413, before any handler) and a JSON body nested 300,000 deep (400): the server goes on;
//  4. the server killed (SIGKILL) in the middle of a turn: after the restart the turn is picked up once, the same
//     message sent again with its key (clientKey) makes nothing new, and a Telegram update already taken is not
//     taken again;
//  5. the provider answers 429, then 503, or cuts its stream mid-answer: one reply, no duplicate or half row; the event
//     stream reconnected: what happened meanwhile is in the conversation once (the app re-reads it on reconnect).
const S = () => randomBytes(9).toString("hex");
const SECRETS = {
  sessionSecret: `s7-session-secret-${S()}`,
  passA: `S7passA-${S()}`,
  passB: `S7passB-${S()}`,
  providerKey: `sk-s7prov-${S()}`,
  vault: `S7vault-${S()}`,
  telegram: `7123456789:AAS7${S()}${S()}`,
};
const extraSecrets: string[] = []; // the Bot API key and the session cookies, once known
const responses: string[] = []; // every API answer of the session (except the one that hands out the Bot API key)

// ── The fake services ────────────────────────────────────────────────────────────────────────────────────────────
let holdMode = true; // first run: a "HOLD" turn never gets its answer (the server is killed meanwhile)
const seen: string[] = [];
const tries = new Map<string, number>();
const held: ServerResponse[] = [];
const tgSent: { chat: string; text: string }[] = [];
let updateServedTimes = 0;
function lastUser(body: any): string {
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "user") return typeof msgs[i].content === "string" ? msgs[i].content : JSON.stringify(msgs[i].content);
  return "";
}
function stream(res: ServerResponse, text: string) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  send({ choices: [{ index: 0, delta: { content: text } }] });
  send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  send({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  res.end("data: [DONE]\n\n");
}
const fake = createServer((req: IncomingMessage, res: ServerResponse) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url ?? "";
    const tg = /^\/bot([^/]+)\/(\w+)$/.exec(url);
    if (tg) {
      res.setHeader("content-type", "application/json");
      const body = raw ? JSON.parse(raw) : {};
      if (tg[1] !== SECRETS.telegram) { res.statusCode = 401; res.end(JSON.stringify({ ok: false, description: "Unauthorized" })); return; }
      if (tg[2] === "getMe") { res.end(JSON.stringify({ ok: true, result: { id: 1, is_bot: true, username: "s7_bot" } })); return; }
      if (tg[2] === "getUpdates") {
        // One update (id 77) from a stranger, served while the offset asked for does not pass it (as Telegram does).
        const want = Number(body.offset ?? 0);
        setTimeout(() => {
          if (want <= 77) { updateServedTimes++; res.end(JSON.stringify({ ok: true, result: [{ update_id: 77, message: { message_id: 5, text: "bonjour depuis Telegram", chat: { id: 4242, type: "private" }, from: { id: 4242, is_bot: false, first_name: "Inconnu" } } }] })); }
          else res.end(JSON.stringify({ ok: true, result: [] }));
        }, want <= 77 ? 50 : 400);
        return;
      }
      if (tg[2] === "sendMessage") tgSent.push({ chat: String(body.chat_id), text: String(body.text ?? "") });
      res.end(JSON.stringify({ ok: true, result: { message_id: 100 + tgSent.length } }));
      return;
    }
    if (req.headers.authorization !== `Bearer ${SECRETS.providerKey}`) { res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid API key" } })); return; }
    if (req.method === "GET" && url === "/v1/models") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "s7-model", object: "model" }] })); return; }
    if (req.method !== "POST" || url !== "/v1/chat/completions") { res.writeHead(404).end("{}"); return; }
    const said = lastUser(JSON.parse(raw));
    seen.push(said);
    const tag = /S7(RATE|CUT|HOLD)/.exec(said)?.[1];
    const n = tag ? (tries.get(tag) ?? 0) + 1 : 0;
    if (tag) tries.set(tag, n);
    if (tag === "RATE" && n === 1) { res.writeHead(429, { "content-type": "application/json", "retry-after": "0" }).end(JSON.stringify({ error: { message: "Rate limit reached, slow down" } })); return; }
    if (tag === "RATE" && n === 2) { res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Service temporarily unavailable" } })); return; }
    if (tag === "RATE") { stream(res, "Réponse après attente RATE-OK"); return; }
    if (tag === "CUT" && n === 1) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Début de réponse coupée " } }] })}\n\n`);
      setTimeout(() => res.socket?.destroy(), 100);
      return;
    }
    if (tag === "CUT") { stream(res, "Réponse complète CUT-OK"); return; }
    if (tag === "HOLD" && holdMode) { held.push(res); return; }
    if (tag === "HOLD") { stream(res, "Reprise après redémarrage HOLD-OK"); return; }
    stream(res, "Bonjour S7");
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const FAKE = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;

// ── The real server ──────────────────────────────────────────────────────────────────────────────────────────────
const dataDir = mkdtempSync(path.join(tmpdir(), "sklubot-s7-live-"));
const port = await new Promise<number>((r) => { const s = netServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => r(p)); }); });
const ORIGIN = `http://localhost:${port}`;
let child: ChildProcess | null = null;
let log = "";
const STRIP = /^(ANTHROPIC|OPENAI|XAI|GEMINI|OPENROUTER|DEEPSEEK|MISTRAL|GROQ|IMAGE|VIDEO|MONSERVICE|TELEGRAM|SLACK|DISCORD|FALLBACK|AUX|DEFAULT_MODEL|NO_SCHEDULER|DEMO_MODE|HOSTED_MODE|SETUP_CODE|SKLUBOT_SETUP_CODE|DB_PATH|DATA_KEY|DATA_KEYS)/;
async function start() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !STRIP.test(k)));
  child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.join(import.meta.dirname, ".."),
    env: {
      ...env, DATA_DIR: dataDir, SESSION_SECRET: SECRETS.sessionSecret, PORT: String(port), PUBLIC_URL: ORIGIN, COMPUTER: "browser",
      OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", ALLOW_PRIVATE_FETCH: "1", RETRY_BASE_MS: "50",
      MONSERVICE_BASE_URL: `${FAKE}/v1`, MONSERVICE_API_KEY: SECRETS.providerKey, MONSERVICE_MODELS: "s7-model", DEFAULT_MODEL: "monservice:s7-model",
      TELEGRAM_API_URL: FAKE, TELEGRAM_RETRY_MS: "50",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", (d) => { log += d; });
  child.stderr!.on("data", (d) => { log += d; });
  const from = log.length;
  await until(async () => log.slice(from).includes("Sklubot is running at") && (await fetch(`${ORIGIN}/api/health`).then((r) => r.status, () => 0)) > 0, "the server", 90_000);
}
async function kill(signal: NodeJS.Signals) {
  const c = child!;
  // Already gone: an exit code, or a signal (on Windows a SIGTERM ends the process at once, exitCode stays null).
  if (c.exitCode !== null || c.signalCode !== null) return;
  await new Promise<void>((r) => { c.once("exit", () => r()); c.kill(signal); });
}
after(async () => {
  if (child) await kill("SIGKILL");
  for (const r of held) r.destroy();
  fake.closeAllConnections(); fake.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function until<T>(probe: () => Promise<T> | T, what: string, ms = 30_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await probe(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}\n--- server log (end) ---\n${log.slice(-3000)}`); await new Promise((r) => setTimeout(r, 50)); }
}
type Jar = { cookie: string };
const A: Jar = { cookie: "" }, B: Jar = { cookie: "" }, A2: Jar = { cookie: "" };
async function call(jar: Jar | null, method: string, url: string, body?: unknown, o: { keep?: boolean; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, ...(jar?.cookie ? { cookie: jar.cookie } : {}), ...o.headers };
  const res = await fetch(`${ORIGIN}/api${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (jar && set && /^sklubot/i.test(set)) { jar.cookie = set.split(";")[0]; extraSecrets.push(jar.cookie.split("=").slice(1).join("=")); }
  const text = await res.text();
  if (o.keep !== false) responses.push(text);
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const rowsOf = async (jar: Jar, botId: string) => (await call(jar, "GET", `/bots/${botId}/rows?limit=500`)).json.rows as any[];
const finals = (rows: any[]) => rows.filter((r) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming && r.body.text);
const usersRows = (rows: any[], text: string) => rows.filter((r) => r.body.kind === "message" && r.body.role === "user" && r.body.text === text);
const replied = (jar: Jar, botId: string, part: string) => until(async () => finals(await rowsOf(jar, botId)).find((r) => r.body.text.includes(part)), `a reply with ${part}`).catch(async (e) => { throw new Error(`${e.message}\n--- rows ---\n${JSON.stringify((await rowsOf(jar, botId)).map((r) => r.body)).slice(-4000)}\n--- model saw ---\n${JSON.stringify(seen).slice(-1500)}`); });
const idle = (jar: Jar, botId: string) => until(async () => { const l = (await call(jar, "GET", "/bots")).json.live?.[botId]; return !l?.running && !l?.awaiting; }, "the bot idle");

/** An event stream read in the background, as the browser's EventSource does. */
function events(jar: Jar) {
  const ctrl = new AbortController();
  let got = "";
  const done = (async () => {
    try {
      const res = await fetch(`${ORIGIN}/api/events`, { headers: { cookie: jar.cookie }, signal: ctrl.signal });
      const reader = res.body!.getReader();
      for (;;) { const { value, done } = await reader.read(); if (done) break; got += new TextDecoder().decode(value); }
    } catch { /* closed */ }
  })();
  return { text: () => got, stop: async () => { ctrl.abort(); await done; return got; } };
}
function rawUpgrade(pathname: string, cookie: string): Promise<string> {
  return new Promise((resolve) => {
    const s = connect(port, "127.0.0.1", () => s.write(`GET ${pathname} HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: ${ORIGIN}\r\nCookie: ${cookie}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`));
    let out = "";
    s.on("data", (d) => { out += d.toString(); });
    s.on("close", () => resolve(out));
    s.on("error", () => resolve(out));
    setTimeout(() => s.destroy(), 3000);
  });
}

let botA = "", botB = "", keyId = "", apiSecret = "";

test("start: the real server, two accounts, a vault value, a Bot API key and a Telegram token", async () => {
  await start();
  assert.equal((await call(A, "POST", "/auth/signup", { email: "alice.s7@example.com", name: "Alice", password: SECRETS.passA, acceptTerms: true })).status, 200);
  assert.equal((await call(B, "POST", "/auth/signup", { email: "bob.s7@example.com", name: "Bob", password: SECRETS.passB, acceptTerms: true })).status, 200);
  botA = (await call(A, "GET", "/bots")).json.bots.find((b: any) => b.primary).id;
  botB = (await call(B, "GET", "/bots")).json.bots.find((b: any) => b.primary).id;
  for (const [jar, id] of [[A, botA], [B, botB]] as const) assert.equal((await call(jar, "PATCH", `/bots/${id}`, { model: "monservice:s7-model" })).status, 200);
  assert.equal((await call(A, "POST", "/vault", { kind: "login", name: "Banque", site: "banque.example", username: "alice", password: SECRETS.vault })).status, 200);
  const made = await call(A, "POST", `/bots/${botA}/api-keys`, { name: "Script", scopes: ["read", "write"] }, { keep: false });
  assert.equal(made.status, 200, made.text);
  apiSecret = made.json.secret;
  extraSecrets.push(apiSecret);
  keyId = made.json.key.id;
  const tg = await call(A, "PUT", `/bots/${botA}/telegram`, { token: SECRETS.telegram });
  assert.equal(tg.status, 200, tg.text);
});

test("a plain turn, then the provider's 429 and 503: one reply each, the user's message once, no half row", async () => {
  await call(A, "POST", `/bots/${botA}/messages`, { text: "Salut" });
  await replied(A, botA, "Bonjour S7");
  await call(A, "POST", `/bots/${botA}/messages`, { text: "S7RATE test" });
  await replied(A, botA, "RATE-OK");
  await idle(A, botA);
  const rows = await rowsOf(A, botA);
  assert.equal(usersRows(rows, "S7RATE test").length, 1, "the user's message once");
  assert.equal(finals(rows).filter((r) => r.body.text.includes("RATE-OK")).length, 1, "one reply");
  assert.ok((tries.get("RATE") ?? 0) >= 3, "429 and 503 were tried again by the server itself");
  assert.equal(new Set(rows.map((r) => r.seq)).size, rows.length, "no row twice");
});

test("a stream cut in the middle of the answer: tried again, one complete reply, the cut half is not left as an answer", async () => {
  await call(A, "POST", `/bots/${botA}/messages`, { text: "S7CUT test" });
  await replied(A, botA, "CUT-OK");
  await idle(A, botA);
  const rows = await rowsOf(A, botA);
  assert.equal(usersRows(rows, "S7CUT test").length, 1);
  assert.equal(finals(rows).filter((r) => r.body.text.includes("CUT-OK")).length, 1);
  assert.equal(finals(rows).filter((r) => r.body.text.includes("Début de réponse coupée") && !r.body.text.includes("CUT-OK")).length, 0, "no half answer left");
  assert.ok(!rows.some((r) => r.body.kind === "message" && r.body.streaming), "nothing left streaming");
});

test("events: B's stream gets nothing of A; A's stream, cut and reopened, loses and doubles nothing in the conversation", async () => {
  const b = events(B);
  const a = events(A);
  await until(() => a.text().includes('"hello"') && b.text().includes('"hello"'), "both streams open");
  await call(A, "POST", `/bots/${botA}/messages`, { text: "Premier pendant la connexion" });
  await replied(A, botA, "Bonjour S7");
  await idle(A, botA);
  const gotA = await a.stop();
  assert.match(gotA, new RegExp(botA), "A's stream carried A's rows");
  // A is offline: a message arrives meanwhile (here through the Bot API), then A reconnects and re-reads the chat.
  const before = (await rowsOf(A, botA)).length;
  const viaApi = await call(null, "POST", "/v1/bot/messages", { text: "Pendant la coupure" }, { headers: { authorization: `Bearer ${apiSecret}` } });
  assert.ok([200, 202].includes(viaApi.status), viaApi.text);
  await until(async () => (await rowsOf(A, botA)).some((r) => r.body.kind === "message" && r.body.role === "user" && /Pendant la coupure/.test(r.body.text)), "the message written while A was offline");
  await idle(A, botA);
  const a2 = events(A);
  await until(() => a2.text().includes('"hello"'), "A's stream back");
  const rows = await rowsOf(A, botA);
  assert.ok(rows.length > before);
  assert.equal(new Set(rows.map((r) => r.seq)).size, rows.length, "every row once after the reconnection");
  assert.equal(rows.filter((r) => r.body.kind === "message" && r.body.role === "user" && /Pendant la coupure/.test(r.body.text)).length, 1);
  await a2.stop();
  const gotB = await b.stop();
  assert.match(gotB, /"hello"/);
  assert.ok(!gotB.includes(botA), "B never received an event about A's bot");
  assert.ok(!/Premier pendant la connexion|Pendant la coupure|Bonjour S7/.test(gotB), "nor A's words");
});

test("sockets: B cannot open A's bot's live screen nor its voice call (404), A is answered for its own bot", async () => {
  assert.match(await rawUpgrade(`/api/bots/${botA}/vnc`, B.cookie), /^HTTP\/1\.1 404/);
  assert.match(await rawUpgrade(`/api/voice/${botA}`, B.cookie), /^HTTP\/1\.1 404/);
  assert.match(await rawUpgrade(`/api/bots/${botA}/vnc`, ""), /^HTTP\/1\.1 401/);
  // A's own bot is found (no Linux computer here, no server voice: "409 Conflict", not "404").
  assert.match(await rawUpgrade(`/api/bots/${botA}/vnc`, A.cookie), /^HTTP\/1\.1 409/);
  assert.match(await rawUpgrade(`/api/voice/${botA}`, A.cookie), /^HTTP\/1\.1 409/);
  // And through the HTTP API, A's conversation is not B's.
  assert.equal((await call(B, "GET", `/bots/${botA}/rows`)).status, 404);
});

test("resource limits on the real server: a 3 MB JSON body is refused (413) before any handler, a deep one is a 400, the server goes on", async () => {
  const deep = await fetch(`${ORIGIN}/api/bots/${botA}/messages`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie: A.cookie }, body: `{"text":${"[".repeat(300_000)}${"]".repeat(300_000)}}` });
  assert.equal(deep.status, 400);
  assert.equal((await deep.json() as { code: string }).code, "bad_request");
  // On a connection of its own: the server answers 413 without reading the rest of the body, then that connection is
  // closed (a pooled client connection reused after it would fail once: D-15, accepted).
  const big = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const payload = JSON.stringify({ text: "y".repeat(3_000_000) });
    const r = httpRequest({ host: "127.0.0.1", port, method: "POST", path: `/api/bots/${botA}/messages`, agent: false, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(payload), origin: ORIGIN, cookie: A.cookie, host: `localhost:${port}`, connection: "close" } }, (res) => {
      let t = ""; res.on("data", (d) => { t += d; }); res.on("end", () => resolve({ status: res.statusCode ?? 0, text: t }));
    });
    // The server may answer and close before the client has finished writing 3 MB: the write then fails (EPIPE /
    // ECONNRESET) — still a refusal before any handler. Any other error is a failure.
    r.on("error", (e: NodeJS.ErrnoException) => (e.code === "EPIPE" || e.code === "ECONNRESET" ? resolve({ status: 413, text: `closed early (${e.code})` }) : reject(e)));
    r.end(payload);
  });
  assert.equal(big.status, 413, big.text.slice(0, 200));
  responses.push(big.text);
  assert.equal((await call(A, "GET", "/bots")).status, 200, "still up");
  assert.ok(!usersRows(await rowsOf(A, botA), "y".repeat(3_000_000)).length);
});

test("revocation is immediate: a signed-out session and a revoked Bot API key fail on the very next request", async () => {
  assert.equal((await call(A2, "POST", "/auth/login", { email: "alice.s7@example.com", password: SECRETS.passA })).status, 200);
  assert.equal((await call(A2, "GET", "/bots")).status, 200);
  const old = A2.cookie;
  assert.equal((await call(A2, "POST", "/auth/logout", {})).status, 200);
  assert.equal((await call({ cookie: old }, "GET", "/bots")).status, 401, "the signed-out session is dead at once");
  assert.equal((await call(A, "GET", "/bots")).status, 200, "the other session of the same account is untouched");
  const bearer = { authorization: `Bearer ${apiSecret}` };
  assert.equal((await call(null, "GET", "/v1/bot", undefined, { headers: bearer })).status, 200, "the key works");
  assert.equal((await call(A, "DELETE", `/bots/${botA}/api-keys/${keyId}`)).status, 200);
  assert.equal((await call(null, "GET", "/v1/bot", undefined, { headers: bearer })).status, 401, "revoked: refused at once");
  assert.equal((await call(B, "DELETE", `/bots/${botA}/api-keys/${keyId}`)).status, 404, "B cannot touch A's keys");
});

test("killed in the middle of a turn: picked up once after the restart; the same message re-sent with its key makes nothing new; a Telegram update is taken once", async () => {
  await until(() => updateServedTimes >= 1 && tgSent.some((m) => m.chat === "4242"), "the Telegram update handled in the first run");
  const tgRepliesBefore = tgSent.filter((m) => m.chat === "4242").length;
  const key = `s7-key-${S()}`;
  const first = await call(A, "POST", `/bots/${botA}/messages`, { text: "S7HOLD jusqu'au redémarrage", clientKey: key });
  assert.equal(first.status, 200, first.text);
  await until(() => held.length >= 1, "the turn waiting on the model");
  await kill("SIGKILL");
  for (const r of held.splice(0)) r.destroy();
  holdMode = false;
  await start();
  await replied(A, botA, "HOLD-OK");
  await idle(A, botA);
  const again = await call(A, "POST", `/bots/${botA}/messages`, { text: "S7HOLD jusqu'au redémarrage", clientKey: key });
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true, "the same key: the first message's row, nothing new");
  await new Promise((r) => setTimeout(r, 500));
  await idle(A, botA);
  const rows = await rowsOf(A, botA);
  assert.equal(usersRows(rows, "S7HOLD jusqu'au redémarrage").length, 1, "the message once");
  assert.equal(finals(rows).filter((r) => r.body.text.includes("HOLD-OK")).length, 1, "one reply after the restart");
  assert.ok(rows.some((r) => r.body.kind === "notice" && /redémarr|restarted/i.test(r.body.text)), "the chat says the work was picked up after the restart");
  // Telegram: the offset was written before the update was handled, so the new process never asks for it again.
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(updateServedTimes, 1, "update 77 was served once in all");
  assert.equal(tgSent.filter((m) => m.chat === "4242").length, tgRepliesBefore, "nothing sent to that chat a second time");
});

test("secrets: in no API answer of the whole session and nowhere in the server's log (both runs)", async () => {
  await kill("SIGTERM");
  const all = [...Object.entries(SECRETS), ...extraSecrets.filter(Boolean).map((s, i) => [`extra${i}`, s] as const)];
  assert.ok(all.length >= 9, "every seeded secret is checked");
  assert.equal((log.match(/Sklubot is running at/g) ?? []).length, 2, "the log of both runs was captured");
  for (const [name, value] of all) {
    assert.ok(value.length >= 16, `${name} is a real secret`);
    assert.ok(!log.includes(value), `${name} is in the server's log`);
    for (const r of responses) assert.ok(!r.includes(value), `${name} is in an API answer: ${r.slice(0, 200)}`);
  }
  // The fake provider was really used with the key (it was not just absent).
  assert.ok(seen.length >= 6);
});
