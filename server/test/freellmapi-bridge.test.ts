import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { freeLlmAvailable, listenFreeLlmBridge, retireFreeLlmConnections, withFreeLlmConnection } from "../src/freellmapi-bridge.js";

test("the private FreeLLMAPI socket sends an authenticated chat through the isolated worker", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(join(tmpdir(), "sklubot-free-bridge-test-"));
  await chmod(root, 0o755);
  const dist = join(root, "server", "dist");
  await mkdir(dist, { recursive: true });
  await writeFile(join(root, "node"), `#!${process.execPath}\nrequire('./server/dist/index.js');\n`, { mode: 0o755 });
  await writeFile(join(dist, "index.js"), `
const {createServer} = require('node:http');
const {admin} = JSON.parse(process.env.FREEAPI_CONFIG_JSON);
createServer(async (req, res) => {
  if (req.url === '/api/auth/login') {
    let data = ''; for await (const part of req) data += part;
    if (JSON.parse(data).password !== admin.password) return res.writeHead(401).end();
    return res.end(JSON.stringify({token: 'session'}));
  }
  if (req.url === '/api/settings/api-key' && req.headers.authorization === 'Bearer session') return res.end(JSON.stringify({apiKey: 'worker-only'}));
  if (req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer worker-only') return res.writeHead(401).end();
  res.writeHead(200, {'content-type': 'text/event-stream', 'x-request-id': 'worker-request'});
  for await (const part of req) res.write(part);
  res.end();
}).listen(Number(process.env.PORT), process.env.HOST);
`);
  process.env.FREELLMAPI_HOME = root;
  process.env.FREELLMAPI_SOCKET = join(root, "runtime.sock");
  const bridge = await listenFreeLlmBridge(process.env.FREELLMAPI_SOCKET);
  try {
    assert.ok(freeLlmAvailable());
    await withFreeLlmConnection({ userId: "test", version: "anonymous", endpoints: [] }, AbortSignal.timeout(6000), async (local) => {
      assert.notEqual(local.key, "worker-only");
      const body = 'data: {"tool_calls":[{"name":"probe"}]}\n\ndata: [DONE]\n\n';
      assert.ok(local.fetch);
      const response = await local.fetch(`${local.origin}/v1/chat/completions`, { body, signal: AbortSignal.timeout(6000) });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-request-id"), "worker-request");
      assert.equal(await response.text(), body);
    });
  } finally {
    await retireFreeLlmConnections("test");
    bridge.close();
    await rm(root, { force: true, recursive: true });
  }
});
