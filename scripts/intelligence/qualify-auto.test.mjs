import {test} from "node:test";
import assert from "node:assert/strict";
import {qualify,autoCases} from "./qualify-auto.mjs";
const model="qwen4-35b-a3b";
test("no work if engine busy",async()=>{
  let posts=0;
  await assert.rejects(qualify({get:async()=>({models:[model],active:1,queued:0}),post:async()=>{posts++},model}),/occupied/);
  assert.equal(posts,0);
});
test("qualifies 15 distinct cases and only records a complete invocation",async()=>{
  let n=0, record;
  const cases=autoCases();
  const result=await qualify({model,record:true,get:async p=>p.endsWith("capabilities")?{models:[model],active:0,queued:0}:{status:"succeeded",result:{answer:JSON.stringify(cases[n-1].expected)},metrics:{tokens:10}},post:async(p,b)=>{if(p==="/v1/jobs"){assert.equal(b.model,model);n++;return {id:"a".repeat(32)}}record=b;return {recorded:15}}});
  assert.equal(result.complete,true); assert.equal(result.results.filter(x=>x.exact).length,15);
  assert.equal(record.results.length,15); assert.equal(new Set(record.results.map(x=>x.mission)).size,15);
});
