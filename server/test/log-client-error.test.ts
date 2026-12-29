import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Structured logs + request id + client display-error reports (28/12/2026, log.ts, clientshared/clienterror.ts):
// one JSON line per event, secrets redacted, the request id echoed and attached, and a broken screen in the
// web app leaves one cleaned log line on the server instead of dying in the browser console.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-log-"));
process.env.SESSION_SECRET = "test-secret-for-log";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo:demo";

const { cleanRequestId, currentRequestId, logLine, withRequestId } = await import("../src/log.js");
const { cleanClientError, clientErrorPayload } = await import("../src/clientshared/clienterror.js");
const { api } = await import("../src/routes.js");

test("structured log line: JSON, level, event, request id, secrets redacted, long strings cut", () => {
  const line = withRequestId("req-test-1234", () =>
    logLine("error", "api_error", { path: "/bots", password: "soleil-levant-42", nested: { apiKey: "sk-abcdef" }, long: "x".repeat(2000) }));
  const parsed = JSON.parse(line);
  assert.equal(parsed.level, "error");
  assert.equal(parsed.event, "api_error");
  assert.equal(parsed.requestId, "req-test-1234");
  assert.equal(parsed.password, "[redacted]");
  assert.equal(parsed.nested.apiKey, "[redacted]");
  assert.ok(parsed.long.length < 1100);
  assert.ok(!line.includes("soleil-levant-42") && !line.includes("sk-abcdef"));
  assert.equal(currentRequestId(), undefined, "the id does not leak outside the request");
});

test("request id: a plain caller id is kept, anything else is replaced", () => {
  assert.equal(cleanRequestId("abc-1234_XYZ"), "abc-1234_XYZ");
  assert.notEqual(cleanRequestId("bad id with spaces and \n newline"), "bad id with spaces and \n newline");
  assert.match(cleanRequestId(undefined), /^[0-9a-f-]{36}$/);
});

test("client error cleaning: area, message and stack kept small, secret shapes and URL queries stripped", () => {
  const report = cleanClientError({
    area: "chat", message: "TypeError: boom token=abc123secret", stack: "at x (https://exemple.fr/app.js?v=secret123)",
  });
  assert.equal(report?.area, "chat");
  assert.ok(!report!.message.includes("abc123secret"));
  assert.ok(!report!.stack!.includes("secret123"));
  assert.equal(cleanClientError({ area: "chat", message: "  " }), null);
  assert.equal(cleanClientError("nope"), null);
  assert.equal(cleanClientError({ area: "bad area!", message: "boom" })?.area, "app");
  assert.equal(clientErrorPayload("settings", new Error("kaput"))?.message, "Error: kaput");
});

test("POST /client-errors logs one structured line and answers 204; every answer carries x-request-id", async () => {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => { lines.push(args.join(" ")); };
  try {
    const res = await api.request("/client-errors", {
      method: "POST", headers: { "content-type": "application/json", "x-request-id": "req-client-42" },
      body: JSON.stringify({ area: "chat", message: "TypeError: cannot read x", stack: "at Chat" }),
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("x-request-id"), "req-client-42");
    const logged = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .find((l) => l?.event === "client_error");
    assert.equal(logged?.area, "chat");
    assert.equal(logged?.requestId, "req-client-42");
    const garbage = await api.request("/client-errors", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nope: true }),
    });
    assert.equal(garbage.status, 204, "a useless report is dropped quietly, never an error for the user");
    assert.ok(garbage.headers.get("x-request-id"), "a request id is generated when none is sent");
  } finally { console.warn = original; }
});

// The deliberately public diagnosis on the sign-in screen is write-only, origin checked and rate limited.
test("client-error reports refuse a foreign browser origin and bound unauthenticated traffic", async () => {
  const report = JSON.stringify({ area: "chat", message: "fixture-error" });
  const foreign = await api.request("/client-errors", { method: "POST", headers: { "content-type": "application/json", host: "localhost", origin: "https://unrelated.example.test" }, body: report });
  assert.equal(foreign.status, 403);
  let blocked = false;
  for (let n = 0; n < 21; n++) {
    const response = await api.request("/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (response.status === 403) { blocked = true; break; }
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
  }
  assert.ok(blocked, "bounded diagnostics must refuse excess reports");
});
