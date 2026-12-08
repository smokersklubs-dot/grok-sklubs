import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = process.env.DATA_DIR || mkdtempSync(join(tmpdir(), "intel-center-"));
const { intelligenceView, _setIntelProbe, IC_CRITERIA } = await import("../src/intelcenter.js");
const { OrchestratorError } = await import("../src/contabo-orchestrator.js");

const ENV = { CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "t".repeat(40) };
const caps = (active = 0, queued = 0) => ({ version: "0.8.1", model: "qwen4-35b-a3b", modes: ["fast", "think"] as any, active, queued });

test("every model and every criterion stays « to evaluate »: no score is invented", async () => {
  _setIntelProbe(async () => caps());
  const v = await intelligenceView(ENV);
  assert.deepEqual(v.criteria, IC_CRITERIA);
  assert.equal(v.criteria.length, 8);
  assert.deepEqual(v.models.map((m) => m.id), ["qwen4", "claude", "codex", "open-source"]);
  assert.equal(v.models.filter((m) => m.main).map((m) => m.id).join(), "qwen4");
  for (const m of v.models) for (const c of IC_CRITERIA) assert.equal(m.scores[c], null);
  assert.equal(v.bench.state, "unavailable");
});

test("the central intelligence's state: ready, busy, then each failure reads as its own state", async () => {
  _setIntelProbe(async () => caps());
  let v = await intelligenceView(ENV);
  assert.equal(v.brain.state, "ready");
  assert.equal(v.brain.version, "0.8.1");
  assert.equal(v.brain.model, "qwen4-35b-a3b");
  assert.deepEqual(v.brain.modes, ["fast", "think"]);
  _setIntelProbe(async () => caps(1, 2));
  v = await intelligenceView(ENV);
  assert.equal(v.brain.state, "busy");
  assert.equal(v.brain.queued, 2);
  for (const [code, state] of [["orchestrator_unauthorized", "unauthorized"], ["orchestrator_timeout", "timeout"], ["orchestrator_unavailable", "offline"], ["orchestrator_response_invalid", "failed"]] as const) {
    _setIntelProbe(async () => { throw new OrchestratorError(code); });
    assert.equal((await intelligenceView(ENV)).brain.state, state, code);
  }
});

test("not configured or badly configured: said plainly, the orchestrator is not called", async () => {
  let calls = 0;
  _setIntelProbe(async () => { calls++; return caps(); });
  assert.equal((await intelligenceView({})).brain.state, "not_configured");
  _setIntelProbe(async () => { calls++; return caps(); });
  assert.equal((await intelligenceView({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "short" })).brain.state, "invalid");
  assert.equal(calls, 0);
});

test("several screens open at once share one call within 15 s", async () => {
  let calls = 0;
  _setIntelProbe(async () => { calls++; return caps(); });
  await Promise.all([intelligenceView(ENV), intelligenceView(ENV), intelligenceView(ENV)]);
  await intelligenceView(ENV);
  assert.equal(calls, 1);
});

test("the screen's data is for the owner and operators only: another account gets 403", async () => {
  const { Hono } = await import("hono");
  const { users } = await import("../src/store.js");
  const { HttpError } = await import("../src/routeinput.js");
  const { registerIntelligenceRoutes } = await import("../src/intelcenter.js");
  const owner = users.create("owner@intel.test", "Owner", "x$not-a-password", "fr");
  const customer = users.create("customer@intel.test", "Customer", "x$not-a-password", "fr");
  _setIntelProbe(async () => caps());
  const as = (id: string) => {
    const app = new Hono<{ Variables: { user: { id: string } } }>();
    app.onError((e, c) => c.json({ error: e.message }, e instanceof HttpError ? e.status : 500));
    app.use("*", async (c, next) => { c.set("user", { id }); await next(); });
    registerIntelligenceRoutes(app, () => ENV);
    return app;
  };
  const ok = await as(owner.id).request("/intelligence-center");
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).brain.state, "ready");
  const refused = await as(customer.id).request("/intelligence-center");
  assert.equal(refused.status, 403);
  const text = await refused.text();
  assert.ok(!text.includes("qwen4") && !text.includes(ENV.CONTABO_ORCHESTRATOR_TOKEN));
});

const BENCH = { groups: [
  { suite: "im-b10", model: "qwen4-35b-a3b", method: "work@0.9.1", level: "agent", runs: 5, succeeded: 3, exact_rate: 0.6, median_seconds: 212.5, last: "2026-12-08T22:10:00Z" },
  { suite: "bad" }, { suite: "d021-adaptive", runs: 4, exact_rate: 7 },
] };
const PROCS = { procedures: [
  { slug: "tests-first", version: 2, stage: "tests", title: "Écrire les tests avant", body: "Toujours…", status: "proposed", updated: "2026-12-08T20:00:00Z" },
  { slug: "../etc", version: 1, status: "active" }, { slug: "ok", version: 1.5, status: "active" },
] };
const SUMMARY = { methods: { "work@0.9.1": { missions: 6, success_rate: 0.833, mean_seconds: 241.2, mean_calls: 2.5 }, broken: "x" } };

test("benchmarks, procedures and experiences come from the central server, malformed rows are dropped", async () => {
  _setIntelProbe({ caps: async () => ({ ...caps(), memory: true, tokens24h: 4470, dailyTokens: 200000 }),
    get: async (_c, path) => (path.startsWith("/v1/bench") ? BENCH : path.endsWith("/procedures") ? PROCS : SUMMARY) });
  const v = await intelligenceView(ENV);
  assert.equal(v.brain.tokens24h, 4470);
  assert.equal(v.brain.dailyTokens, 200000);
  assert.equal(v.bench.state, "ok");
  if (v.bench.state === "ok") {
    assert.equal(v.bench.rows.length, 2);
    assert.deepEqual(v.bench.rows[0], { suite: "im-b10", model: "qwen4-35b-a3b", method: "work@0.9.1", level: "agent", runs: 5, succeeded: 3, exactRate: 0.6, medianSeconds: 212.5, last: "2026-12-08T22:10:00Z" });
    assert.equal(v.bench.rows[1].exactRate, null, "an impossible rate is not shown");
  }
  assert.ok(v.procedures.state === "ok" && v.procedures.rows.length === 1 && v.procedures.rows[0].slug === "tests-first");
  assert.ok(v.experiences.state === "ok" && v.experiences.rows.length === 1 && v.experiences.rows[0].missions === 6);
  for (const m of v.models) for (const c of IC_CRITERIA) assert.equal(m.scores[c], null, "bench results never become grid scores by themselves");
});

test("memory not opened to Sklubot: said so, its routes are not called", async () => {
  const paths: string[] = [];
  _setIntelProbe({ caps: async () => caps(), get: async (_c, path) => { paths.push(path); return BENCH; } });
  const v = await intelligenceView(ENV);
  assert.equal(v.procedures.state, "not_enabled");
  assert.equal(v.experiences.state, "not_enabled");
  assert.deepEqual(paths, ["/v1/bench/summary"]);
  _setIntelProbe({ caps: async () => ({ ...caps(), memory: true }), get: async (_c, path) => {
    if (path.startsWith("/v1/memory")) throw new OrchestratorError("orchestrator_unauthorized", "memory_not_enabled");
    throw new OrchestratorError("orchestrator_timeout");
  } });
  const w = await intelligenceView(ENV);
  assert.equal(w.procedures.state, "not_enabled");
  assert.equal(w.bench.state, "offline");
});

test("the owner's decision goes to the central server; an unknown procedure is a 404, a bad slug never leaves", async () => {
  const { decideProcedure } = await import("../src/intelcenter.js");
  const posted: string[] = [];
  _setIntelProbe({ caps: async () => caps(), post: async (_c, path) => { posted.push(path); if (path.includes("/missing/")) throw new OrchestratorError("orchestrator_refused", "not_found"); return {}; } });
  await decideProcedure(ENV, "tests-first", 2, "activate");
  await decideProcedure(ENV, "tests-first", 1, "retire");
  assert.deepEqual(posted, ["/v1/memory/procedures/tests-first/2/activate", "/v1/memory/procedures/tests-first/1/retire"]);
  await assert.rejects(decideProcedure(ENV, "missing", 1, "activate"), (e: any) => e.status === 404);
  await assert.rejects(decideProcedure(ENV, "../x", 1, "activate"), (e: any) => e.status === 400);
  await assert.rejects(decideProcedure({}, "tests-first", 1, "activate"), (e: any) => e.status === 409);
  assert.equal(posted.length, 3);
});
