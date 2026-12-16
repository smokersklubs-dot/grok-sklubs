import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The held run survives a restart: a new process approves, the write goes out once, the graph resumes. Local fixture only.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-wf-resume-restart-"));
let posts = 0;
const server = createServer((req, res) => {
  const chunks: Buffer[] = []; req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => { if (req.method === "POST") posts++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ got: JSON.parse(Buffer.concat(chunks).toString() || "null") })); });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
function life(mode: string) {
  return new Promise<any>((resolve, reject) => {
    const c = spawn(process.execPath, ["--import", "tsx", "test/fixtures/wf-resume-child.ts", mode, origin], { env: { ...process.env, DATA_DIR: dir } });
    let out = "", err = ""; c.stdout.on("data", (d) => out += d); c.stderr.on("data", (d) => err += d);
    const t = setTimeout(() => { c.kill(); reject(Error("timeout")); }, 90000);
    c.on("close", () => { clearTimeout(t); const l = out.split("\n").find((x) => x.startsWith("RESULT ")); l ? resolve(JSON.parse(l.slice(7))) : reject(Error("no result: " + err.slice(-600))); });
  });
}
test("a held write is approved by a new process: sent once, the graph resumes, a further restart changes nothing", async () => {
  try {
    const a = await life("hold");
    assert.equal(a.status, "awaiting_approval"); assert.ok(a.approvalId);
    assert.equal(posts, 0);
    const b = await life("approve");
    assert.equal(b.before, "awaiting_approval");
    assert.equal(b.approval, "done");
    assert.equal(b.status, "ok", b.error);
    assert.deepEqual(JSON.parse(b.result), { id: 9 });
    assert.equal(posts, 1);
    const c = await life("again");
    assert.equal(c.pending, 0); assert.deepEqual(c.statuses, ["done"]);
    assert.equal(posts, 1, "nothing was sent again");
  } finally { server.closeAllConnections?.(); await new Promise<void>((r) => server.close(() => r())); }
});
