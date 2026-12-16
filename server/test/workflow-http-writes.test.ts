import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfwrite-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

// A write that may have been applied must never be sent twice. Local fake service only.
const hits: string[] = [];
const server = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    hits.push(`${req.method} ${req.url}`);
    if (req.url === "/fail500") { res.writeHead(500); res.end("boom"); return; }
    if (req.url === "/limited") { res.writeHead(429, { "retry-after": "0" }); res.end("slow down"); return; }
    if (req.url === "/slow") { setTimeout(() => { if (!res.destroyed) { res.writeHead(200); res.end("late"); } }, 3000); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end('{"ok":true}');
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
after(() => { server.closeAllConnections(); return new Promise<void>((r) => server.close(() => r())); });
const base = `http://127.0.0.1:${port}`;

const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { runWorkflow } = await import("../src/workflow-runner.js");
const { UNCERTAIN_WRITE } = await import("../src/workflow-http.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";
const owner = users.create("wf-write@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const run = (op: Record<string, unknown>) => {
  const d: WorkflowDraft = { id: "w" + Math.random().toString(36).slice(2, 8), ownerId: owner.id, version: 1, status: "draft",
    nodes: [{ id: "s", kind: "trigger", label: "In", config: { input: { a: 1 } } }, { id: "c", kind: "action", label: "Appel", config: { operation: { kind: "http", retryDelayMs: 100, retries: 3, ...op } } }, { id: "r", kind: "report", label: "Out" }],
    edges: [{ id: "e1", source: "s", target: "c" }, { id: "e2", source: "c", target: "r" }] };
  return runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
};
const count = (needle: string) => hits.filter((h) => h.includes(needle)).length;

test("a POST answered 500 is sent once, marked uncertain, and stops the run", async () => {
  const r = await run({ method: "POST", url: `${base}/fail500`, body: { mode: "input" } });
  assert.equal(count("POST /fail500"), 1, "no repeat of a write that may have been applied");
  assert.equal(r.status, "error");
  assert.equal(r.steps[1]!.uncertain, true);
  assert.match(r.error, /incertain/);
  assert.equal(r.steps[2]!.status, "skipped");
});
test("« continue on failure » never hides an uncertain write", async () => {
  const r = await run({ method: "DELETE", url: `${base}/fail500`, continueOnFail: true });
  assert.equal(count("DELETE /fail500"), 1);
  assert.equal(r.status, "error", "an uncertain write is never a success");
  assert.equal(r.steps[1]!.uncertain, true);
});
test("a POST that times out is not repeated (the request may have arrived)", async () => {
  const before = count("POST /slow");
  const r = await run({ method: "POST", url: `${base}/slow`, timeoutMs: 1000 });
  assert.equal(count("POST /slow") - before, 1);
  assert.equal(r.status, "error");
  assert.equal(r.steps[1]!.uncertain, true);
  assert.ok(r.error.includes(UNCERTAIN_WRITE.slice(0, 20)));
});
test("a 429 is retried even for a write (the service refused before doing anything)", async () => {
  const before = count("PUT /limited");
  const r = await run({ method: "PUT", url: `${base}/limited`, retries: 2 });
  assert.equal(count("PUT /limited") - before, 3, "first try plus two retries");
  assert.equal(r.status, "error");
  assert.notEqual(r.steps[1]!.uncertain, true, "a plain refusal is not an uncertain write");
});
test("a refused connection is retried for a write: nothing was ever sent", async () => {
  const r = await run({ method: "POST", url: "http://127.0.0.1:1/never", retries: 2, retryDelayMs: 100 });
  assert.equal(r.steps[1]!.attempts!.length, 3);
  assert.notEqual(r.steps[1]!.uncertain, true);
});
test("a read is still retried on 5xx, and a good write runs once", async () => {
  const before = count("GET /fail500");
  const r = await run({ method: "GET", url: `${base}/fail500`, retries: 2 });
  assert.equal(count("GET /fail500") - before, 3);
  assert.equal(r.status, "error");
  const ok = await run({ method: "POST", url: `${base}/fine`, body: { mode: "input" } });
  assert.equal(ok.status, "ok", ok.error);
  assert.equal(count("POST /fine"), 1);
});
