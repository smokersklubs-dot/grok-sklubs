import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// The actual CLI must speak the same ACP initialization contract as acpengine.ts.
// No API keys, no user home, no session/prompt. CI runs this inside a networkless container.
const home = await mkdtemp(join(tmpdir(), "ollobu-acp-"));
try {
  const child = spawn("opencode", ["acp"], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, "config"),
      XDG_DATA_HOME: join(home, "data"), XDG_CACHE_HOME: join(home, "cache"),
      OPENCODE_DISABLE_AUTOUPDATE: "true", LANG: "C.UTF-8" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: child.stdout });
  const exited = new Promise(resolve => child.once("close", resolve));
  try {
    const response = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("OpenCode ACP initialization timed out")), 30000);
      child.once("error", err => { clearTimeout(timeout); reject(err); });
      child.once("close", code => { clearTimeout(timeout); reject(new Error("OpenCode exited before initialization: " + code)); });
      child.stdin.on("error", err => { clearTimeout(timeout); reject(err); });
      lines.on("line", line => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.id !== 1) return;
        clearTimeout(timeout);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      });
      child.stdin.write(JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "initialize",
        params: {
          protocolVersion: 1,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
          clientInfo: { name: "sklubot", version: "1.0.0" },
        },
      }) + "\n");
    });
    assert.equal(response?.protocolVersion, 1);
    assert.equal(response?.agentCapabilities?.mcpCapabilities?.http, true);
    console.log("Real OpenCode ACP v1 initialization with MCP HTTP passed; no model prompt");
  } finally {
    lines.close();
    child.stdin.destroy();
    child.kill("SIGKILL");
    await exited;
  }
} finally {
  await rm(home, { recursive: true, force: true });
}
