import test from "node:test";
import assert from "node:assert/strict";
import { TEXT_CASES, TEXT_CASE_DEFS, isTextCase, checkTextCase } from "../../server/src/local-gpu-lab-cases.ts";
test("recognizes exactly six fixed lab cases and no arbitrary input", () => {
  assert.equal(TEXT_CASES.length,6);
  assert.equal(new Set(TEXT_CASES).size,6);
  for(const name of TEXT_CASES) {
    assert.equal(isTextCase(name),true);
    assert.ok(TEXT_CASE_DEFS[name].prompt.length > 10);
  }
  for(const name of ["arbitrary", "", "coding-v1 extra", "__proto__"]) assert.equal(isTextCase(name),false);
});
test("five non-JSON cases require exact output rather than executing model code",()=>{
  for(const name of TEXT_CASES.filter(n=>n!=="json-v1")){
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
