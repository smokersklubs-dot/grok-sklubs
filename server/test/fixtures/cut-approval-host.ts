import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// Shared by approval-restart.test.ts and approval-restart-early.test.ts: each case starts four or five real servers in a
// row, so they are split in two files to stay far from the time limit of one file.
// A fictitious app is served here; its « publish » hangs for as long as `slow` says, so the kill lands in the middle.
export const published: string[] = [];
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

export interface Seen { asked: string[]; paused: number; kept: number; card: { status: string; outcome?: string }; steps: string[]; notices: { text: string; action: { kind: string; status: string; reason?: string } | null }[]; unsure: number; replies: string[] }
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
export async function scenario(where: "chat" | "thread", cut: string, body: (next: (phase: string) => Promise<Seen>) => Promise<void>) {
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
