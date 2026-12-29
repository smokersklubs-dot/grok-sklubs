import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Isolated data folder and settings must be in place before the server modules load.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-msg-limit-"));
process.env.SESSION_SECRET = "test-secret-for-message-limit-only-0123456789";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { api } = await import("../src/routes.js");
const { MAX_MESSAGE_CHARS, MESSAGE_TOO_LONG } = await import("../src/clientshared/messagelimit.js");
const { tr } = await import("../src/i18n.js");

/**
 * The message limit, server side (clientshared/messagelimit.ts): 32,000 characters, the same number the
 * composer shows. At the limit the message goes through; one character over, a clean 413 in the reader's
 * language — never a 500, never a stored row, and attachments are not counted.
 */
let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

let botId = "";
const userRows = async () => ((await call("GET", `/bots/${botId}/rows`)).json.rows as any[]).filter((r) => r.body.kind === "message" && r.body.role === "user");

test("a French account and its first bot", async () => {
  const res = await call("POST", "/auth/signup", { email: "limite@example.com", name: "Limite", password: "correct horse", locale: "fr" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const bots = (await call("GET", "/bots")).json.bots as any[];
  assert.equal(bots.length, 1);
  botId = bots[0].id;
});

test("the refusal text is translated, French first", () => {
  assert.equal(tr("fr", MESSAGE_TOO_LONG), "Ce message est trop long (32 000 caractères au maximum). Raccourcis-le, ou joins le texte comme fichier.");
  assert.notEqual(tr("es", MESSAGE_TOO_LONG), MESSAGE_TOO_LONG, "Spanish too");
  assert.equal(MAX_MESSAGE_CHARS, 32_000);
});

test("20,000 characters (the hard test) and exactly 32,000 are accepted", async () => {
  const a = await call("POST", `/bots/${botId}/messages`, { text: "a".repeat(20_000) });
  assert.equal(a.status, 200, JSON.stringify(a.json).slice(0, 200));
  assert.equal(a.json.row.body.text.length, 20_000);
  const b = await call("POST", `/bots/${botId}/messages`, { text: "b".repeat(MAX_MESSAGE_CHARS) });
  assert.equal(b.status, 200, JSON.stringify(b.json).slice(0, 200));
  assert.equal(b.json.row.body.text.length, MAX_MESSAGE_CHARS);
});

test("one character over: a clean 413 in French, and nothing is stored", async () => {
  const before = (await userRows()).length;
  const res = await call("POST", `/bots/${botId}/messages`, { text: "c".repeat(MAX_MESSAGE_CHARS + 1) });
  assert.equal(res.status, 413, JSON.stringify(res.json).slice(0, 200));
  assert.equal(res.json.error, "Ce message est trop long (32 000 caractères au maximum). Raccourcis-le, ou joins le texte comme fichier.");
  assert.equal((await userRows()).length, before, "no row was written for the refused message");
});

test("attachments are not counted: a short text with files still goes, an over-long text with files is refused for its text", async () => {
  const ok = await call("POST", `/bots/${botId}/messages`, { text: "voici le fichier", attachments: ["uploads/inexistant.txt"] });
  assert.equal(ok.status, 200, JSON.stringify(ok.json).slice(0, 200));
  const over = await call("POST", `/bots/${botId}/messages`, { text: "d".repeat(MAX_MESSAGE_CHARS + 1), attachments: ["uploads/inexistant.txt"] });
  assert.equal(over.status, 413);
});

test("the parallel conversation's first message has the same limit", async () => {
  const over = await call("POST", `/bots/${botId}/parallel`, { text: "e".repeat(MAX_MESSAGE_CHARS + 1) });
  assert.equal(over.status, 413, JSON.stringify(over.json).slice(0, 200));
  assert.match(String(over.json.error), /32 000/);
});
