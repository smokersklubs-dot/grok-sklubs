import {test} from "node:test";
import assert from "node:assert/strict";
import {qualify,autoCases} from "./qualify-auto.mjs";
import {AUTO_CASE_IDS} from "../../server/src/agent/qualified-auto.ts";
const model="venus";
test("no work if engine busy",async()=>{
  let posts=0;
  await assert.rejects(qualify({get:async()=>({models:[model],active:1,queued:0}),post:async()=>{posts++},model}),/occupied/);
  assert.equal(posts,0);
});
test("qualifies 15 distinct cases and records a complete invocation",async()=>{
  let n=0, record;
  const cases=autoCases();
  const result=await qualify({model,record:true,get:async p=>p.endsWith("capabilities")?{models:[model],active:0,queued:0}:{status:"succeeded",result:{answer:JSON.stringify(cases[n-1].expected)},metrics:{tokens:10}},post:async(p,b)=>{if(p==="/v1/jobs"){assert.equal(b.model,model);n++;return {id:"a".repeat(32)}}record=b;return {recorded:15}}});
  assert.equal(result.complete,true); assert.equal(result.results.filter(x=>x.exact).length,15);
  assert.equal(record.results.length,15); assert.equal(new Set(record.results.map(x=>x.mission)).size,15);
});

test("records an incomplete started campaign if the engine becomes busy",async()=>{
  let n=0, record;
  const result=await qualify({model,record:true,get:async p=>p.endsWith("capabilities")?{models:[model],active:n?1:0,queued:0}:{status:"succeeded",result:{answer:"16"}},post:async(p,b)=>{if(p==="/v1/jobs"){n++;return {id:"a".repeat(32)}}record=b;return {recorded:b.results.length}}});
  assert.equal(result.complete,false);
  assert.equal(result.recorded,true);
  assert.equal(record.results.length,1);
});

test("the benchmark and Auto selector use precisely the same manifest",()=>{
  for(const [level,ids] of Object.entries(AUTO_CASE_IDS)) {
    assert.deepEqual(autoCases().filter(c=>c.level===level).map(c=>c.mission),ids);
  }
});

test("do not launch a job for a substring of a malformed inventory", async () => {
  let posts = 0;
  await assert.rejects(qualify({
    model, get: async () => ({ models: "not-venus", active: 0, queued: 0 }),
    post: async () => { posts++; throw Error("unexpected job"); },
  }), /not advertised/);
  assert.equal(posts, 0);
});

test("losing the next inventory read preserves only completed cases in the registry", async () => {
  let record;
  let jobs = 0;
  const report = await qualify({
    model, record: true,
    get: async path => {
      if (path !== "/v1/capabilities") return { status: "succeeded", result: { answer: "16" } };
      if (jobs) throw Error("inventory timeout");
      return { models: [model], active: 0, queued: 0 };
    },
    post: async (path, body) => {
      if (path === "/v1/jobs") { jobs++; return { id: "c".repeat(32) }; }
      assert.equal(path, "/v1/bench/results");
      record = body;
      return { recorded: body.results.length };
    },
  });
  assert.equal(jobs, 1);
  assert.equal(report.complete, false);
  assert.equal(report.recorded, true);
  assert.equal(record.results.length, 1);
  assert.equal(record.results[0].mission, autoCases()[0].mission);
  assert.equal(record.results[0].exact, true);
});
