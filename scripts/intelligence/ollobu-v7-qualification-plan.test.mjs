import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localGpuQualificationPlan } from "../../server/src/local-gpu-lab-cases.ts";
import { localGpuConfig, LOCAL_GPU_MODELS } from "../../server/src/local-gpu-policy.ts";

const captured = JSON.parse(readFileSync(new URL("../../docs/intelligence/evidence/ollobu-transformers-v7-391080395.json", import.meta.url), "utf8"));

test("qualification status reports the exact V7 bridge results, not native certification", () => {
  const plan = localGpuQualificationPlan();
  const report = plan.externalTextEvidence;
  assert.ok(report, "V7 evidence is missing from qualification status");
  assert.equal(report.notebookVersion, 391080395);
  assert.equal(report.protocol, captured.protocol);
  assert.equal(report.source, captured.source);
  assert.equal(report.nativeInferenceVerified, false);
  assert.equal(report.dispatchEnabled, false);
  assert.equal(report.qualifiedScope, "isolated-synthetic-bridge");
  assert.equal(captured.dispatch, false);
  assert.equal(captured.full_pass, false);
  const rows = Object.values(captured.models).flatMap(model => model.rows);
  assert.equal(report.total, rows.length);
  assert.equal(report.passed, rows.filter(row => row.passed).length);
  assert.equal(report.cudaObserved, rows.filter(row => row.hits.every(hit => hit > 0) && row.cuda_ms.every(ms => ms > 0)).length);
  assert.deepEqual(report.models.map(model => model.model).sort(), Object.keys(captured.models).sort());
  for (const model of report.models) {
    const source = captured.models[model.model];
    assert.equal(model.passed, source.rows.filter(row => row.passed).length);
    assert.equal(model.total, source.rows.length);
    assert.equal(model.jsonPassed, source.rows.filter(row => row.case.startsWith("json") && row.passed).length);
    assert.equal(model.successUnder800ms, source.rows.filter(row => row.passed && row.ms < 800).length);
    assert.equal(model.medianBridgeMs, source.median_ms);
    assert.equal(model.nativeQualified, false);
  }
});

test("V7 recommendations match observed reasoning and JSON failures", () => {
  const report = localGpuQualificationPlan().externalTextEvidence;
  assert.ok(report, "V7 evidence is missing");
  const byModel = Object.fromEntries(report.models.map(model => [model.model, model]));
  assert.equal(byModel["qwen3-8b"].recommendation, "general-and-reasoning-candidate");
  assert.equal(byModel["qwen3-4b"].recommendation, "light-text-excluding-reasoning");
  assert.equal(byModel["deepseek-r1-0528-qwen3-8b"].recommendation, "blocked");
  assert.equal(captured.models["qwen3-4b"].rows.filter(row => row.case === "reasoning" && row.passed).length, 0);
});

test("external evidence cannot widen the native manifest or enable ordinary routing", () => {
  const plan = localGpuQualificationPlan();
  assert.equal(plan.dispatchEnabled, false);
  assert.equal(plan.ordinarySelectorEnabled, false);
  assert.equal(plan.nativeInferenceVerified, false);
  assert.equal(plan.retainedModelCases, 36);
  assert.equal(LOCAL_GPU_MODELS.length, 3);
  assert.ok(plan.externalTextEvidence, "V7 evidence is missing");
  for (const entry of plan.externalTextEvidence.models) {
    assert.equal(localGpuConfig({OLLOBU_GPU_ENABLED:"1",OLLOBU_GPU_ISOLATED_LAB:"1",OLLOBU_GPU_MODEL:entry.model,OLLOBU_GPU_TOKEN:"x".repeat(32)}), null);
  }
});
