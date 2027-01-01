import test from "node:test";
import assert from "node:assert/strict";
import { requireLabJson, classifyLabJsonFailure, GpuInvalidJsonError } from "../../server/src/local-gpu-json.ts";

test("exact malformed synthetic V7 JSON is rejected rather than repaired", () => {
  assert.throws(() => requireLabJson("{took:Ġ3,Ġcount:Ġ3}"), error => {
    assert.ok(error instanceof GpuInvalidJsonError);
    assert.deepEqual(classifyLabJsonFailure(error), { code: "invalid_model_json", status: 422 });
    return true;
  });
});
test("complete object only, without extracting or guessing", () => {
  for (const raw of ["", '{"status":"ok"', 'prefix {"count":3}', '{"count":3} suffix', '[]', 'null', '{"count":3}{"count":3}']) {
    assert.throws(() => requireLabJson(raw), GpuInvalidJsonError);
  }
  assert.equal(requireLabJson('  {"status":"ok", "count":3} '), '{"status":"ok","count":3}');
  // Syntactic acceptance does not assert semantic success; the fixed case scorer owns that decision.
  assert.equal(requireLabJson('{"count":999}'), '{"count":999}');
});
test("genuine transport errors never become invalid JSON diagnoses", () => {
  assert.equal(classifyLabJsonFailure(new Error("worker offline")), null);
  assert.equal(classifyLabJsonFailure({status:422}), null);
  assert.equal(classifyLabJsonFailure(null), null);
});
