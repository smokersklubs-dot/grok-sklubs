import test from "node:test";
import assert from "node:assert/strict";
import { readSupervisorWorkers } from "../src/creative-compute-supervisor-workers.js";
const raw = { registered: 3, online: 1, revoked: 1, executionAuthorized: false };
test("registry aggregate exposes only allowed fields and never grants execution", () => {
  const result = readSupervisorWorkers({ status: () => ({ ...raw, secret: "private", tenantId: "tenant", session: "session" }) });
  assert.deepEqual(result, { status: "available", ...raw });
});
test("absent, broken and inconsistent registries remain unknown", () => {
  assert.equal(readSupervisorWorkers().status, "unknown");
  assert.equal(readSupervisorWorkers({ status: () => { throw Error("offline"); } }).status, "unknown");
  for (const patch of [{ online: -1 }, { revoked: 3 }, { registered: 129 }, { registered: 2.5 }, { online: "1" }, { executionAuthorized: true }]) {
    const v = readSupervisorWorkers({ status: () => ({ ...raw, ...patch }) });
    assert.deepEqual(v, { status: "unknown", registered: null, online: null, revoked: null, executionAuthorized: false });
  }
});
test("a measured empty registry differs from an unavailable registry", () => {
  assert.deepEqual(readSupervisorWorkers({ status: () => ({ registered: 0, online: 0, revoked: 0, executionAuthorized: false }) }), { status: "available", registered: 0, online: 0, revoked: 0, executionAuthorized: false });
});
test("aborted observations cannot access or publish registry data", () => {
  const c = new AbortController(); c.abort();
  let calls = 0;
  assert.equal(readSupervisorWorkers({ status: () => { calls++; return raw; } }, c.signal).status, "unknown");
  assert.equal(calls, 0);
  const d = new AbortController();
  assert.equal(readSupervisorWorkers({ status: () => { d.abort(); return raw; } }, d.signal).status, "unknown");
});
