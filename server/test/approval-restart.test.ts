import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// The server stops (SIGKILL, distinct processes, same database) around an action the owner has just approved. The bot
// must be free again after the restart, the approved action must never run twice, and one that never started must run.
// A fictitious app is served here; its « publish » hangs for as long as `slow` says, so the kill lands in the middle.
const published: string[] = [];
let slow = true;
const sessions = new Map<string, StreamableHTTPServerTransport>();
const app = createServer(async (req, res) => {
  if (req.url === "/calls") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(published)); return; }
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  const sid = req.headers["mcp-session-id"] as string | undefined;
  if (sid) { const t = sessions.get(sid); if (!t) { res.statusCode = 404; res.end(); return; } await t.handleRequest(req, res, body); return; }
  const mcp = new McpServer({ name: "carnet", version: "1.0.0" });
  mcp.registerTool("publish_note", { description: "Publish a note", inputSchema: { text: z.string() } }, async ({ text }) => {
    published.push(text);
    if (slow) await new Promise((r) => setTimeout(r, 60_000).unref());
    return { content: [{ type: "text", text: "published" }] };
  });
  const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized: (id) => { sessions.set(id, transport); } });
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
});
await new Promise<void>((r) => app.listen(0, "127.0.0.1", () => r()));
const origin = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
after(() => { app.closeAllConnections(); app.close(); });

interface Seen { asked: string[]; paused: number; kept: number; card: { status: string; outcome?: string }; steps: string[]; notices: { text: string; action: { kind: string; status: string; reason?: string } | null }[]; unsure: number; replies: string[] }
function life(dir: string, phase: string, where: string, state = "") {
  return new Promise<any>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "test/fixtures/cut-approval-child.ts", phase, where, origin, state], { env: { PATH: process.env.PATH, DATA_DIR: dir } });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("close", (_code, signal) => {
      clearTimeout(timer);
      const line = out.split("\n").find((l) => l.startsWith("RESULT "));
      if (line) resolve(JSON.parse(line.slice(7)));
      else if (phase.startsWith("cut-") && signal === "SIGKILL" && !err.includes("Error")) resolve(null);
      else reject(new Error(`${phase}: no result (${signal}) ${err.slice(-900)}`));
    });
  });
}
async function scenario(where: "chat" | "thread", cut: string, body: (next: (phase: string) => Promise<Seen>) => Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-cut-approval-"));
  published.length = 0;
  slow = true;
  try {
    const state = JSON.stringify(await life(dir, "setup", where));
    await life(dir, cut, where, state);
    slow = false;
    await body((phase) => life(dir, phase, where, state));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const where of ["chat", "thread"] as const) {
  test(`${where}: the server dies during the approved action — the bot is free again, the action is not redone, Continue is offered`, { timeout: 120_000 }, async () => {
    await scenario(where, "cut-during", async (next) => {
      const seen = await next("restart");
      assert.equal(seen.paused, 0, "nothing holds the bot any more");
      assert.deepEqual(published, ["un"], "the approved action ran once; the one after it, never approved, did not run");
      assert.equal(seen.kept, 0, "the message kept behind the card is released");
      assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
      assert.equal(seen.card.status, "allowed");
      assert.equal(seen.card.outcome, "uncertain", "the card does not leave the owner guessing");
      assert.ok(!seen.steps.includes("running") && !seen.steps.includes("waiting"), JSON.stringify(seen.steps));
      const offer = seen.notices.filter((n) => n.action?.kind === "continue" && n.action.status === "pending");
      assert.equal(offer.length, 1, JSON.stringify(seen.notices));
      assert.match(offer[0].text, /Le serveur a redémarré pendant que je faisais « .*publish note.* »\. Je ne le refais pas tout seul/);
      const after = await next("continue");
      assert.ok(after.asked.some((t) => t.includes("Before redoing anything, check the current state")), JSON.stringify(after.asked));
      assert.deepEqual(published, ["un"], "Continue checks first, it does not replay the action");
      const again = await next("restart");
      assert.equal(again.notices.filter((n) => n.action?.kind === "continue").length, 1, "one notice, not one per restart");
    });
  });
}

test("a bot already left stuck by an earlier restart is freed at the next one, without redoing the action", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-during", async (next) => {
    assert.equal((await next("as-before")).paused, 1);
    const seen = await next("restart");
    assert.equal(seen.paused, 0);
    assert.equal(seen.kept, 0);
    assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
    assert.deepEqual(published, ["un"]);
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 1);
  });
});

for (const cut of ["cut-before", "cut-starting"]) {
  test(`${cut}: the owner said yes, the server dies before the action started — it runs once after the restart`, { timeout: 120_000 }, async () => {
    await scenario("chat", cut, async (next) => {
      const seen = await next("restart");
      assert.deepEqual(published, ["un"], "the approved action is not lost");
      assert.equal(seen.card.status, "pending", "the second note of the batch now asks in its turn");
      assert.equal(seen.paused, 1);
      assert.equal(seen.kept, 1, "the message still waits behind the new card");
      assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 0);
    });
  });
}

test("answered, never used, and nothing left to pick it up (an earlier restart dropped it): the bot is freed, the action is offered, not done", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-starting", async (next) => {
    assert.equal((await next("as-before")).paused, 1);
    const seen = await next("restart");
    assert.equal(seen.paused, 0);
    assert.equal(seen.kept, 0);
    assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
    assert.deepEqual(published, [], "a yes of before is not acted on out of the blue");
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue" && n.action.status === "pending").length, 1);
  });
});

test("… but one set aside on a usage cap's card waits for that card", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-starting", async (next) => {
    await next("on-a-cap");
    const seen = await next("restart");
    assert.equal(seen.paused, 1);
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 0);
    assert.deepEqual(published, []);
  });
});
