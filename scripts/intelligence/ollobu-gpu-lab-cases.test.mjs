import test from "node:test";
import assert from "node:assert/strict";
import { NATIVE_TEXT_CASES, KAGGLE_TEXT_CASES, TEXT_CASES, TEXT_CASE_DEFS, isTextCase, checkTextCase } from "../../server/src/local-gpu-lab-cases.ts";
test("recognizes six native cases and six original Kaggle prompts, with JSON shared", () => {
  assert.equal(NATIVE_TEXT_CASES.length,6);
  assert.equal(KAGGLE_TEXT_CASES.length,6);
  assert.equal(TEXT_CASES.length,11);
  assert.equal(new Set(TEXT_CASES).size,11);
  for(const name of TEXT_CASES) {
    assert.equal(isTextCase(name),true);
    assert.ok(TEXT_CASE_DEFS[name].prompt.length > 10);
  }
  for(const name of ["arbitrary", "", "coding-v1 extra", "__proto__"]) assert.equal(isTextCase(name),false);
});
test("five native non-JSON cases require exact output rather than executing model code",()=>{
  for(const name of NATIVE_TEXT_CASES.filter(n=>n!=="json-v1")){
    const expected=TEXT_CASE_DEFS[name].expected;
    assert.equal(checkTextCase(name,expected,null),true);
    assert.equal(checkTextCase(name,expected+" extra",null),false);
  }
});
test("JSON requires exact semantic fields and no malformed result",()=>{
  assert.equal(checkTextCase("json-v1","","{\"status\":\"ok\",\"count\":3}"),true);
  for(const value of [null,"{}","null","[]","bad","{\"status\":\"ok\",\"count\":2}","{\"status\":\"ok\",\"count\":3,\"extra\":true}"])
    assert.equal(checkTextCase("json-v1","",value),false);
});
