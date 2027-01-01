import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { orchestratorTurn, type TurnEvent } from "../src/contabo-orchestrator.js";

const KEY = "local-regression-fixture-not-a-real-key";
const JOB = "a".repeat(32);
type StreamMode = "unavailable" | "truncated" | "invalid-terminal" | "failed" | "requeued" | "crlf" | "cr-only" | "mixed-fragments" | "bom-multiline";
async function fixture(t: TestContext, mode: StreamMode) {
  const calls: string[] = [];
  const server = createServer((req, res) => {
    calls.push(req.method + " " + req.url);
    req.resume();
    assert.equal(req.headers.authorization, "Bearer " + KEY);
    if (req.method === "POST" && req.url === "/v1/jobs") {
      res.writeHead(202, {"content-type": "application/json"}).end(JSON.stringify({id: JOB}));
    } else if (req.method === "POST" && req.url === "/v1/jobs/" + JOB + "/cancel") {
      res.writeHead(200, {"content-type": "application/json"}).end('{"status":"cancelled"}');
    } else if (req.url === "/v1/jobs/" + JOB + "/stream?cancel_on_disconnect=1") {
      if (mode === "unavailable") {
        res.writeHead(503, {"content-type": "application/json"}).end('{}');
        return;
      }
      res.writeHead(200, {"content-type": "text/event-stream"});
      const send = (event: string, data: unknown) => res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n");
      if (mode === "truncated") send("delta", {text: "partial"});
      if (mode === "invalid-terminal") send("done", {id: JOB, status: "running"});
      if (mode === "failed") send("done", {id: JOB, status: "failed", error: "engine_failed"});
      if (mode === "requeued") {
        send("delta", {text: "partial"});
        send("requeued", {});
        send("reset", {});
        send("delta", {text: "final"});
        send("done", {id: JOB, status: "succeeded", result: {answer: "final"}});
      }
      if (mode === "crlf" || mode === "cr-only" || mode === "mixed-fragments" || mode === "bom-multiline") {
        const terminal = JSON.stringify({id: JOB, status: "succeeded", result: {answer: "final"}});
        if (mode === "bom-multiline") {
          res.end("\uFEFFevent: delta\ndata: {\ndata: \"text\": \"final\"}\n\nevent:done\ndata:" + terminal + "\n\n");
          return;
        }
        if (mode === "mixed-fragments") {
          // Deliberately split CRLF across writes, and mix valid terminators.
          res.write(": ping\r");
          setImmediate(() => {
            res.write("\nevent:delta\r");
            setImmediate(() => {
              res.write("\ndata:{\"text\":\"final\"}\n\r");
              setImmediate(() => res.end("\nevent: done\r\ndata: " + terminal + "\r\n\r\n"));
            });
          });
          return;
        }
        const nl = mode === "crlf" ? "\r\n" : "\r";
        res.write("event:delta" + nl + "data:{\"text\":\"final\"}" + nl + nl);
        res.write("event:done" + nl + "data:" + terminal + nl + nl);
      }
      res.end();
    } else res.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => { server.closeAllConnections(); return new Promise<void>(r => server.close(() => r())); });
  const config = {host: "127.0.0.1", port: (server.address() as AddressInfo).port, token: KEY, timeoutMs: 10000};
  return {config, calls, cancelled: () => calls.filter(c => c === "POST /v1/jobs/" + JOB + "/cancel").length};
}
const turns = [{role: "user" as const, content: "Synthetic request"}];

for (const mode of ["unavailable", "truncated", "invalid-terminal"] as const) {
  test("accepted job is explicitly cancelled after " + mode + " stream", async t => {
    const f = await fixture(t, mode);
    await assert.rejects(orchestratorTurn(f.config, turns, "fast", () => {}), /orchestrator_response_invalid/);
    assert.equal(f.cancelled(), 1);
  });
}
test("stop before opening the stream explicitly cancels the accepted job", async t => {
  const f = await fixture(t, "truncated");
  const controller = new AbortController();
  await assert.rejects(orchestratorTurn(f.config, turns, "fast", () => {}, controller.signal, {
    onActivity: () => controller.abort(),
  }), /probe_cancelled/);
  assert.equal(f.cancelled(), 1);
});
test("confirmed terminal failure does not send redundant cancellation", async t => {
  const f = await fixture(t, "failed");
  await assert.rejects(orchestratorTurn(f.config, turns, "fast", () => {}), /job_failed/);
  assert.equal(f.cancelled(), 0);
});
test("pause and resume preserve the job and reset partially streamed output", async t => {
  const f = await fixture(t, "requeued");
  const events: TurnEvent[] = [];
  const r = await orchestratorTurn(f.config, turns, "fast", e => events.push(e));
  assert.equal(r.answer, "final");
  assert.deepEqual(events.map(e => e.type), ["answer", "progress", "reset", "answer"]);
  assert.equal(f.calls.filter(c => c === "POST /v1/jobs").length, 1);
  assert.equal(f.cancelled(), 0);
});

test("callback failure after job acceptance cancels the job", async t => {
  const f = await fixture(t, "truncated");
  let activity = 0;
  await assert.rejects(orchestratorTurn(f.config, turns, "fast", () => {}, undefined, {
    onActivity: () => { if (++activity > 1) throw Error("synthetic callback failure"); },
  }), /orchestrator_response_invalid/);
  assert.equal(f.cancelled(), 1);
});

for (const mode of ["crlf", "cr-only", "mixed-fragments", "bom-multiline"] as const) {
  test("valid SSE line endings and field syntax: " + mode, async t => {
    const f = await fixture(t, mode);
    const events: TurnEvent[] = [];
    const result = await orchestratorTurn(f.config, turns, "fast", e => events.push(e));
    assert.equal(result.answer, "final");
    assert.deepEqual(events, [{type: "answer", text: "final"}]);
    assert.equal(f.cancelled(), 0);
    assert.notEqual(result.firstTokenMs, null);
  });
}
