import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, after } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "sklubot-knowledge-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "test-secret-test-secret-knowledge";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { db } = await import("../src/db.js");
const { approvals, bots, memories, rows } = await import("../src/store.js");
const { provenanceOf } = await import("../src/knowledgeroutes.js");
const jars = new Map<string, string>();

async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", cookie: jars.get(who) ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookie = res.headers.get("set-cookie");
  if (cookie?.startsWith("sklubot")) jars.set(who, cookie.split(";")[0]!);
  return { status: res.status, cache: res.headers.get("cache-control"), json: await res.json().catch(() => null) as any };
}
// Close the app database first: on Windows its open WAL handles make rmSync fail with EPERM.
after(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test("knowledge uses real account sources, refuses strangers and preserves provenance", async () => {
  assert.equal((await call("anon", "GET", "/knowledge")).status, 401);
  const a = await call("a", "POST", "/auth/signup", { email: "knowledge-a@example.com", name: "Owner A", password: "password-123" });
  const b = await call("b", "POST", "/auth/signup", { email: "knowledge-b@example.com", name: "Owner B", password: "password-234" });
  assert.equal(a.status >= 200 && a.status < 300, true);
  assert.equal(b.status >= 200 && b.status < 300, true);
  const ownerId = a.json.user.id as string;
  const foreignId = b.json.user.id as string;
  const ownerBot = bots.list(ownerId).find(x => x.kind === "agent") ?? bots.create(ownerId, { name: "Owner bot" });
  const foreignBot = bots.list(foreignId).find(x => x.kind === "agent") ?? bots.create(foreignId, { name: "Foreign bot" });
  const quote = "orchid sentinel original private phrase";
  const sourceRow = rows.append(ownerBot, { kind: "message", role: "user", text: quote });
  rows.append(ownerBot, { kind: "message", role: "assistant", text: quote });
  const note = memories.add(ownerBot.id, "orchid private note", "chat", { quote });
  memories.add(foreignBot.id, "foreign orchid secret");
  const sourceId = "memory-" + ownerBot.id;
  const catalogue = await call("a", "GET", "/knowledge");
  assert.equal(catalogue.status, 200);
  assert.equal(catalogue.cache, "no-store");
  assert.ok(catalogue.json.sources.some((s: any) => s.id === sourceId));
  assert.ok(!catalogue.json.sources.some((s: any) => s.botId === foreignBot.id));
  const page = await call("a", "GET", "/knowledge/sources/" + sourceId);
  assert.equal(page.status, 200);
  assert.ok(page.json.items.some((i: any) => i.id === note.id && i.provenance.kind === "message"));
  assert.equal((await call("b", "GET", "/knowledge/sources/" + sourceId)).status, 404);
  assert.equal((await call("a", "GET", "/knowledge/sources/memory-" + foreignBot.id)).status, 404);
  const hits = await call("a", "GET", "/knowledge/search?q=orchid");
  assert.equal(hits.status, 200);
  assert.ok(hits.json.hits.some((h: any) => h.sourceId === sourceId && h.excerpt === note.text));
  assert.ok(!JSON.stringify(hits.json).includes("foreign orchid secret"));
  assert.equal(provenanceOf(note).kind, "message");
  const ref = "message:" + ownerBot.id + ":" + sourceRow.generation + ":" + sourceRow.seq;
  const url = "/resolve?ref=" + encodeURIComponent(ref);
  const resolved = await call("a", "GET", url);
  assert.equal(resolved.status, 200);
  assert.equal(resolved.cache, "no-store");
  assert.deepEqual(resolved.json.conversation, { botId: ownerBot.id, generation: sourceRow.generation, seq: sourceRow.seq, thread: 0 });
  assert.equal((await call("b", "GET", url)).status, 404);
  assert.equal((await call("anon", "GET", url)).status, 401);
  assert.equal((await call("a", "GET", "/resolve?ref=message:" + ownerBot.id + ":1:999999999")).status, 404);
  const deleted = rows.append(ownerBot, { kind: "message", role: "user", text: "", deleted: true });
  assert.equal((await call("a", "GET", "/resolve?ref=message:" + ownerBot.id + ":" + deleted.generation + ":" + deleted.seq)).status, 404);
  const approval = approvals.create(ownerBot.id, ownerId, sourceRow.generation, sourceRow.seq, "test");
  const decisionUrl = "/resolve?ref=decision:" + approval.id;
  assert.equal((await call("a", "GET", decisionUrl)).json.kind, "decision");
  assert.equal((await call("b", "GET", decisionUrl)).status, 404);
  const echo = "assistant only source never said by user";
  rows.append(ownerBot, { kind: "message", role: "assistant", text: echo });
  const echoNote = memories.add(ownerBot.id, "echo note", "chat", { quote: echo });
  assert.equal(provenanceOf(echoNote).ref, null);
  const duplicate = "duplicate quote from two user messages";
  rows.append(ownerBot, { kind: "message", role: "user", text: duplicate });
  rows.append(ownerBot, { kind: "message", role: "user", text: duplicate });
  const duplicateNote = memories.add(ownerBot.id, "ambiguous note", "chat", { quote: duplicate });
  assert.equal(provenanceOf(duplicateNote).ref, null);
});

test("knowledge: another account's team-notes workspace is invisible and unopenable (hard test 3)", async () => {
  // Accounts a/b already exist from the test above; a creates a workspace with a team note.
  const ws = await call("a", "POST", "/workspaces", { name: "Notes privees A" });
  assert.equal(ws.status, 200, JSON.stringify(ws.json));
  const wsId = ws.json.workspace?.id ?? ws.json.id;
  assert.ok(wsId, JSON.stringify(ws.json));
  const added = await call("a", "POST", `/team-memory/workspace/${wsId}`, { text: "orchid team secret of A" });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const sourceId = `team-workspace-${wsId}`;
  const mine = await call("a", "GET", "/knowledge");
  assert.ok(mine.json.sources.some((s: any) => s.id === sourceId), "the owner sees their team notes");
  const theirs = await call("b", "GET", "/knowledge");
  assert.ok(!theirs.json.sources.some((s: any) => s.id === sourceId), "another account must not list it");
  assert.ok(!JSON.stringify(theirs.json).includes("Notes privees A"), "not even its name");
  assert.equal((await call("b", "GET", "/knowledge/sources/" + sourceId)).status, 404, "nor open it");
  assert.equal((await call("b", "GET", `/team-memory/workspace/${wsId}`)).status, 404, "nor read its notes directly");
  const hits = await call("b", "GET", "/knowledge/search?q=orchid");
  assert.ok(!JSON.stringify(hits.json).includes("team secret of A"), "nor find its notes by search");
});
