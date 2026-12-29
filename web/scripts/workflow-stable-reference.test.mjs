import test from "node:test";
import assert from "node:assert/strict";
import {stableWorkflowPointer,stableWorkflowReference,stableReferencesIn,workflowActiveSources,workflowAncestorIds,invalidStableWorkflowMappings,staticWorkflowHttpsAddress} from "../../server/src/workflow-reference.ts";
const edges=[{source:"start",target:"choice"},{source:"choice",target:"left"},{source:"choice",target:"right"},{source:"left",target:"sink"},{source:"right",target:"sink"}];
const steps=["start","choice","left","right"].map(nodeId=>({nodeId,status:"ok"}));
const values=new Map([["start",{n:1}],["choice",{n:1}],["left",{n:2}],["right",{n:3}],["foreign",{n:99}]]);
test("stable pointers parse exact immutable IDs and escaped JSON path",()=>{
  assert.equal(stableWorkflowReference("a_b-1","/x~1y/~0"),"{{#a_b-1/x~1y/~0}}");
  assert.deepEqual(stableWorkflowPointer("#a_b-1/x~1y/~0"),{nodeId:"a_b-1",path:"/x~1y/~0"});
  assert.deepEqual(stableWorkflowPointer("#a"),{nodeId:"a",path:""});
  for(const bad of ["#","@a/x","#a/b~2","#a/__proto__","#a/x y","#a/b?c","#bad.id/x"])assert.equal(stableWorkflowPointer(bad),null);
  for(const bad of ["{{#a/x","{{#a/~3}}","{{#bad.id/x}}"])assert.throws(()=>stableReferencesIn(bad));
  assert.deepEqual(stableReferencesIn({a:"{{#a/x}}",b:["{{@legacy/x}}","{{ #b }}"]}),[{nodeId:"a",path:"/x"},{nodeId:"b",path:""}]);
});
test("ancestry is graph-specific; output must be on active successful path, with no sibling fallback",()=>{
  assert.deepEqual([...workflowAncestorIds(edges,"sink")].sort(),["choice","left","right","start"]);
  const out=workflowActiveSources(edges,"sink",values,steps,new Map([["choice","right"]]));
  assert.deepEqual(Object.keys(out).sort(),["choice","right","start"],"an inconsistent snapshot cannot expose the unchosen branch");
  assert.equal(out.foreign,undefined);
  const inactiveSteps=steps.map(s=>s.nodeId==="left"?{...s,status:"skipped"}:s);
  const actual=workflowActiveSources(edges,"sink",values,inactiveSteps,new Map([["choice","right"]]));
  assert.deepEqual(Object.keys(actual).sort(),["choice","right","start"]);
  const uncertain=inactiveSteps.map(s=>s.nodeId==="right"?{...s,uncertain:true}:s);
  assert.deepEqual(Object.keys(workflowActiveSources(edges,"sink",values,uncertain,new Map([["choice","right"]]))),[]);
  assert.deepEqual(Object.keys(workflowActiveSources(edges,"sink",values,[...inactiveSteps,{nodeId:"right",status:"ok"}],new Map([["choice","right"]]))),[]);
});
test("removed or disconnected producer blocks preflight; rename and homonyms do not",()=>{
  const graph={nodes:[{id:"start",kind:"trigger",label:"old"},{id:"sink",kind:"action",label:"old",config:{operation:{kind:"http",url:"https://api.example.test?q={{#start/n}}"}}}],edges:[{source:"start",target:"sink"}]};
  assert.deepEqual(invalidStableWorkflowMappings(graph),[]);
  graph.nodes[0].label="new";assert.deepEqual(invalidStableWorkflowMappings(graph),[]);
  assert.deepEqual(invalidStableWorkflowMappings({...graph,edges:[]}),["sink"]);
  assert.deepEqual(invalidStableWorkflowMappings({...graph,nodes:graph.nodes.slice(1)}),["sink"]);
  assert.equal(staticWorkflowHttpsAddress("https://api.example.test/v1?q={{#start/n}}"),true);
  assert.equal(staticWorkflowHttpsAddress("https://{{#start/site}}/v1"),false);
});
