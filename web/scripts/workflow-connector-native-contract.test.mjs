import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "tsx/esm/api";
const unregister=register();
const { capabilityProjection }=await import("../../server/src/universal-capabilities.ts");
const { describeOperation,preflightOperation }=await import("../../server/src/universal-operation-contract.ts");
unregister();
import { canBindConnector,connectorAccess,connectorArgumentIssues,connectorScope,currentConnectorVerification,editConnectorField,matchesConnectorContract,normalizedConnectorArgs,parseConnectorArgs,validConnectorCatalogue } from "../src/lib/workflowConnectorForm.ts";
const schema={type:"object",properties:{resource:{type:"string",enum:["items","records"],description:"fixture-private-description",default:"fixture-private-default"},limit:{type:"integer",minimum:1,maximum:10},enabled:{type:"boolean"}},required:["resource","limit"]};
const sources=[{adapter:"mcp-remote",connectionId:"remote-a",connectionName:"Fixture MCP",connectionState:"connected",operation:"read",effect:"read-declared",schema},{adapter:"http",connectionId:"http-a",connectionName:"Fixture API",connectionState:"approved-not-tested",operation:"GET /items",effect:"read-declared",schema}];
test("real native contract projection -> guided arguments -> preflight remains non-authorizing",()=>{
 const operations=capabilityProjection(sources);
 assert.equal(validConnectorCatalogue({operations,truncated:false,executionAuthorized:false}),true);
 for(const cap of operations){
  assert.equal(canBindConnector(cap),true);
  const contract=describeOperation(sources,cap.id);
  assert.equal(matchesConnectorContract("owner","bot",cap,contract.capability),true);
  assert.doesNotMatch(JSON.stringify(contract),/fixture-private/);
  let args=editConnectorField("{}",contract.fields.find(f=>f.name==="resource"),"items");
  args=editConnectorField(args,contract.fields.find(f=>f.name==="limit"),"5");
  assert.deepEqual(connectorArgumentIssues(args,contract.fields),{invalidJson:false,missing:[],unknown:[],invalid:[]});
  const result=preflightOperation(sources,cap.id,cap.schemaHash,parseConnectorArgs(args));
  assert.equal(result.valid,true);assert.equal(result.executionAuthorized,false);
  const receipt={scope:connectorScope("owner","bot",cap),args:normalizedConnectorArgs(args)};
  assert.equal(currentConnectorVerification(receipt,connectorScope("other","bot",cap),args),false);
  assert.equal(currentConnectorVerification(receipt,connectorScope("owner","bot",cap),args),true);
  assert.throws(()=>preflightOperation(sources,cap.id,cap.schemaHash,{resource:"invalid",limit:5}));
  assert.throws(()=>preflightOperation(sources,cap.id,cap.schemaHash,{resource:"items",limit:100}));
  assert.throws(()=>preflightOperation(sources,cap.id,"changed",parseConnectorArgs(args)));
 }
});
test("unavailable connection and declared write stay non-permissive in UI and contract",()=>{
 const unready={...sources[0],connectionState:"disconnected"};
 const write={...sources[0],operation:"write",effect:"write-declared"};
 const [c,w]=capabilityProjection([unready,write]);
 assert.equal(connectorAccess(c),"unavailable");assert.equal(connectorAccess(w),"unavailable");
 assert.throws(()=>preflightOperation([unready],c.id,c.schemaHash,{resource:"items",limit:5}));
 // A generic contract can check a declared write shape but never grant execution.
 assert.equal(preflightOperation([write],w.id,w.schemaHash,{resource:"items",limit:5}).executionAuthorized,false);
 assert.equal(canBindConnector(w),false);
});
