import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { guardedFetch } from "../src/net.js";

test("guarded audio transport pauses the producer while the consumer waits for playback, and cancels cleanly", async () => {
  let producerFinished = false;
  let disconnected = false;
  let closed!: () => void;
  const upstreamClosed = new Promise<void>((resolve) => { closed = resolve; });
  const server = http.createServer(async (_req, res) => {
    res.on("close", () => { disconnected = true; closed(); });
    res.writeHead(200, { "content-type": "audio/pcm" });
    const chunk = Buffer.alloc(64 * 1024, 7);
    try {
      // Finite but far larger than transport buffers. An unbounded adapter drains this even without a body reader.
      for (let n = 0; n < 1024 && !res.destroyed; n++) {
        if (!res.write(chunk)) await new Promise<void>((resolve) => {
          const done = () => { res.off("drain", done); res.off("close", done); resolve(); };
          res.once("drain", done); res.once("close", done);
        });
      }
      if (!res.destroyed) { producerFinished = true; res.end(); }
    } catch { /* client cancellation ends the producer */ }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;
  const stop = new AbortController();
  try {
    // Explicit test-only exact origin; global SSRF policy stays enabled.
    const response = await guardedFetch(`${origin}/voice`, { privateOrigin: origin, signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(producerFinished, false, "not reading the response must backpressure the HTTP producer");
    const reader = response.body!.getReader();
    const first = await reader.read();
    assert.ok(first.value?.byteLength, "first PCM is readable while the upstream response is still open");
    stop.abort();
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
    await upstreamClosed;
    assert.equal(disconnected, true, "cancellation closes the upstream HTTP connection");
  } finally {
    stop.abort();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
