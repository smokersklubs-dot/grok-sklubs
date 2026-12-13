import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateRoutineGraph,pinRoutineGraph,runPinnedRoutineGraph } from "../src/workflow-routine-data.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";
const draft:WorkflowDraft={id:"orders",ownerId:"owner",version:1,status:"draft",nodes:[
 {id:"start",kind:"trigger",label:"Input",config:{input:[{id:"A",total:20},{id:"B",total:5}]}},
 {id:"filter",kind:"action",label:"Filter",config:{operation:{kind:"filter",test:{path:"/total",op:"gte",value:10}}}},
 {id:"map",kind:"action",label:"Map",config:{operation:{kind:"map",fields:{id:"/id"}}}},
 {id:"report",kind:"report",label:"Report"}
 ],edges:[{id:"e1",source:"start",target:"filter"},{id:"e2",source:"filter",target:"map"},{id:"e3",source:"map",target:"report"}]};
const item={draft,revision:1};
const lookup=(owner:string,id:string)=>owner==="owner"&&id==="orders"?item:null;
test("WF final: executes real deterministic JSON transformations and stable result fingerprint",()=>{
 const a=evaluateRoutineGraph(draft,"owner");
 assert.equal(a.steps,4);assert.deepEqual(JSON.parse(JSON.stringify(a.result)),[{id:"A"}]);
 assert.match(a.sha256,/^[a-f0-9]{64}$/);
 assert.equal(evaluateRoutineGraph(draft,"owner").sha256,a.sha256);
});
test("WF final: pins exact revision and rejects edited, foreign, missing or unpinned graph",()=>{
 const pin=pinRoutineGraph("owner","orders@1",lookup);
 assert.match(pin,/^orders@1@[a-f0-9]{64}$/);
 assert.equal(runPinnedRoutineGraph("owner",pin,lookup).steps,4);
 assert.throws(()=>runPinnedRoutineGraph("owner","orders@1",lookup));
 assert.throws(()=>runPinnedRoutineGraph("other",pin,lookup));
 assert.throws(()=>runPinnedRoutineGraph("owner",pin,()=>({...item,revision:2})));
 assert.throws(()=>runPinnedRoutineGraph("owner",pin,()=>({...item,draft:{...draft,nodes:draft.nodes.map(n=>({...n,label:n.label+"!"}))}})));
});
test("WF final: rejects agent, approval, branches, external actions and invalid mappings",()=>{
 for(const kind of ["agent","approval","condition"] as const){
  assert.throws(()=>evaluateRoutineGraph({...draft,nodes:draft.nodes.map(n=>n.id==="filter"?{...n,kind}:n)},"owner"));
 }
 assert.throws(()=>evaluateRoutineGraph({...draft,nodes:draft.nodes.map(n=>n.id==="filter"?{...n,config:{operation:{kind:"http",url:"https://example.test"}}}:n)},"owner"));
 assert.throws(()=>evaluateRoutineGraph({...draft,nodes:draft.nodes.map(n=>n.id==="map"?{...n,config:{operation:{kind:"select",path:"/missing"}}}:n)},"owner"));
 assert.throws(()=>evaluateRoutineGraph({...draft,edges:[...draft.edges,{id:"dup",source:"start",target:"filter"}]},"owner"));
});
