import { test } from "node:test";
import assert from "node:assert/strict";
import { teamActivityState, endedActivityState, sameState } from "../../server/src/clientshared/taskactivity.ts";
import { createRequire } from "node:module";
const { expressionPlan } = createRequire(import.meta.url)("./live-companion-assets.cjs");
const agent=(id,companionId,live)=>({id,companionId,live});
const lane=(thread,running,waiting=false,at=1000)=>({thread,running,awaiting:waiting?{reason:"PRIVATE",since:at}:null,activity:{kind:"thinking",detail:"SECRET",since:at},startedAt:at});
test("group counts lanes once, waiting priority, stable order and no private text",()=>{
  const a=agent("private-a","cube-rose",{...lane(0,true),tasks:[lane(0,true),lane(0,true,true),lane(2,true,false,4000)]});
  const b=agent("private-b","anneau-menthe",lane(0,true,false,3000));
  const result=teamActivityState([a,b,a]);
  assert.deepEqual(result,{step:"",steps:0,startedAt:1,awaiting:true,companionId:"cube-rose",teamPortraits:"cube-rose:surprised|anneau-menthe:think",teamRunning:2,teamWaiting:1});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|SECRET|private-a|private-b/);
  assert.ok(sameState(result,teamActivityState([b,a])));
});
test("max three faces, no fake success, empty and stale identities",()=>{
  const a=[0,1,2,3].map(i=>agent(String(i),"cube-rose",lane(0,true,false,1000+i)));
  const state=teamActivityState(a);
  assert.equal(state.teamRunning,4);
  assert.equal(state.teamPortraits.split("|").length,3);
  assert.equal(teamActivityState([]),null);
  assert.equal(teamActivityState([agent("x","cube-rose",lane(0,false))]),null);
  assert.equal(teamActivityState([agent("x","../secret",lane(0,true))]).teamPortraits,"");
  assert.deepEqual(endedActivityState(state),{step:"",steps:0,startedAt:1,awaiting:false,teamPortraits:"",teamRunning:0,teamWaiting:0});
  assert.equal(sameState(state,{...state,teamWaiting:1}),false);
});
test("expression derivatives never use another colour or a nonexistent original",()=>{
  const rows=expressionPlan(["cube-rose","anneau-menthe"],"/source","/out","/target",p=>p.endsWith("cube-rose-think.webp"));
  assert.deepEqual(rows.map(r=>r.name),["companion-cube-rose-think-54","companion-cube-rose-think-96"]);
  assert.ok(rows.every(r=>r.source==="/source/cube-rose-think.webp"));
});
