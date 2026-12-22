import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The real server (src/index.ts) behind a tunnel or a proxy that keeps its connections for later requests: cloudflared
// for 90 s. The server must keep them longer, or a request sent at the moment it closes one is lost.
const PROXY_KEEPS_SEC = 90;
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-keepalive-"));
let child: ChildProcess | null = null, socket: Socket | null = null;
after(() => { socket?.destroy(); child?.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });

const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a connection left idle is kept longer than the proxy in front keeps it, and used again", async () => {
  const port = await freePort();
  child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.resolve(import.meta.dirname, ".."), stdio: "ignore",
    env: { PATH: process.env.PATH, HOME: dir, DATA_DIR: dir, PORT: String(port), SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", PUBLIC_URL: `http://127.0.0.1:${port}` },
  });
  for (let i = 0; ; i++) {
    if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 240 && child.exitCode === null, "the server starts");
    await pause(250);
  }
  const s = socket = connect(port, "127.0.0.1");
  let got = "", closed = false;
  s.setEncoding("utf8").on("data", (d) => { got += d; }).on("close", () => { closed = true; }).on("error", () => { closed = true; });
  const ask = async () => {
    got = "";
    s.write("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n");
    for (let i = 0; i < 100 && !closed && !got.includes("\r\n\r\n"); i++) await pause(50);
    return got;
  };
  const kept = Number(/^keep-alive: timeout=(\d+)/im.exec(await ask())?.[1] ?? 0);
  await pause(7000); // past Node's own 5 s, and its second of margin
  assert.equal(closed, false, "still open after 7 s without a request");
  assert.match(await ask(), /^HTTP\/1\.1 200/, "and used again");
  assert.ok(kept > PROXY_KEEPS_SEC, `the server says it keeps it ${kept} s: more than ${PROXY_KEEPS_SEC}`);
});
