import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Browser-extension support (botapi.ts, 2026-12-13): a program (the extension) uploads a file into the
// bot's library (POST /v1/bot/attachments, multipart, write scope), then sends a message carrying it
// (attachments: [{ path }]). Paths resolve inside the bot's own library only; scopes and sizes enforced.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-extattach-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "apiscript:api-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { apiLimits } = await import("../src/botapi.js");
const { RateWindow } = await import("../src/hardening.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

registerProvider({
  id: "apiscript", label: "Api script", models: ["api-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const text = "vu";
    req.onText?.(text);
    return { content: [{ type: "text", text }] as Block[], stopReason: "end", model: "api-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string | null, method: string, url: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", ...extra };
  if (who && jars[who]) headers.cookie = jars[who];
  const res = await api.request(url, { method, headers, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const resetLimits = () => { apiLimits.perAddress = new RateWindow(600, 60_000); apiLimits.perKey = new RateWindow(600, 60_000); apiLimits.writes = new RateWindow(600, 60_000); };
async function upload(secret: string, name: string, bytes: Buffer, type = "text/plain") {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name, { type }));
  const res = await api.request("/v1/bot/attachments", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
    body: form,
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const key = (secret: string, method: string, url: string, body?: unknown) =>
  call(null, method, url, body, { authorization: `Bearer ${secret}` });

let botId = "";
let writeSecret = "";
let readSecret = "";

test("setup: account, bot, write + read keys", async () => {
  resetLimits();
  const su = await call("a", "POST", "/auth/signup", { email: "ext@attach.example", name: "Ext", password: "password123", acceptTerms: true });
  assert.ok(su.json?.user?.id, su.text);
  botId = (await call("a", "POST", "/bots", { name: "Attach Bot" })).json.bot.id;
  writeSecret = (await call("a", "POST", `/bots/${botId}/api-keys`, { name: "Extension", scopes: ["read", "write"] })).json.secret;
  readSecret = (await call("a", "POST", `/bots/${botId}/api-keys`, { name: "Reader", scopes: ["read"] })).json.secret;
  assert.ok(botId && writeSecret && readSecret);
});

test("upload stores the file in the bot's library; sending with it attaches it to the message", async () => {
  resetLimits();
  const up = await upload(writeSecret, "capture-onglet.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), "image/png");
  assert.equal(up.status, 201, up.text);
  const attPath = up.json.attachment.path as string;
  assert.match(attPath, /^uploads\//);
  assert.equal(up.json.attachment.name, "capture-onglet.png");

  const sent = await key(writeSecret, "POST", "/v1/bot/messages", { text: "Regarde cette capture", attachments: [{ path: attPath }] });
  assert.equal(sent.status, 202, sent.text);
  const row = q.get<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND seq = ?", botId, sent.json.seq)!;
  const body = JSON.parse(row.body);
  assert.equal(body.attachments[0].path, attPath);
  assert.equal(body.origin.kind, "api");

  const waited = await key(writeSecret, "GET", `/v1/bot/messages/${sent.json.seq}/wait?timeout=15`);
  assert.equal(waited.json.status, "done", waited.text);
});

test("scopes and paths are enforced: read-only cannot upload or attach; traversal and unknown paths are refused", async () => {
  resetLimits();
  const ro = await upload(readSecret, "x.txt", Buffer.from("hello"));
  assert.equal(ro.status, 403);
  assert.equal(ro.json.code, "scope");
  const trav = await key(writeSecret, "POST", "/v1/bot/messages", { text: "x", attachments: [{ path: "../secret.txt" }] });
  assert.equal(trav.status, 400);
  assert.equal(trav.json.code, "attachment");
  const unknown = await key(writeSecret, "POST", "/v1/bot/messages", { text: "x", attachments: [{ path: "uploads/nope.png" }] });
  assert.equal(unknown.status, 400);
  const tooMany = await key(writeSecret, "POST", "/v1/bot/messages", { text: "x", attachments: Array.from({ length: 6 }, (_, i) => ({ path: `uploads/${i}.png` })) });
  assert.equal(tooMany.status, 400);
});

test("an oversized upload is refused (10 MB at most)", async () => {
  resetLimits();
  const big = await upload(writeSecret, "big.bin", Buffer.alloc(10 * 1024 * 1024 + 1, 65));
  assert.equal(big.status, 413, big.text.slice(0, 200));
});

test("the extension package is present and Declares the Bot API calls it makes", async () => {
  const manifestPath = path.resolve(import.meta.dirname, "../../extension/manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("scripting"), "the selected-text grab needs scripting");
  assert.ok(manifest.commands["ask-about-screen"], "the ask-about-the-screen shortcut is declared");
  assert.equal(manifest.background.service_worker, "background.js");
  const panel = readFileSync(path.resolve(import.meta.dirname, "../../extension/panel.js"), "utf8");
  assert.match(panel, /\/bot\/attachments/, "the panel uploads captures");
  assert.match(panel, /\/bot\/messages/, "the panel sends through the Bot API");
  assert.match(panel, /captureVisibleTab/, "the panel can capture the tab");
  assert.match(panel, /executeScript/, "the panel can grab the selected text");
  assert.match(panel, /texte-selectionne\.txt/, "the selected text goes as a text attachment");
});
