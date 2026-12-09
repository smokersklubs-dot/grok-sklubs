import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateWorkflowData } from "../src/workflow-data.js";
import { inspectOpenApi } from "../src/workflow-openapi.js";
test("WF03.5 deterministic JSON filtering, mapping, merge and strict conditions",()=>{
 const items=[{id:1,total:20},{id:2,total:5}];
 const selected=evaluateWorkflowData(items,{kind:"filter",test:{path:"/total",op:"gte",value:10}});
 assert.deepEqual(JSON.parse(JSON.stringify(evaluateWorkflowData(selected,{kind:"map",fields:{id:"/id"}}))),[{id:1}]);
 assert.equal(evaluateWorkflowData({n:"20"},{kind:"condition",test:{path:"/n",op:"gt",value:10}}),false);
 assert.deepEqual(evaluateWorkflowData([[1],[2,3]],{kind:"merge"}),[1,2,3]);
});
test("WF03.5 rejects missing paths, prototype traversal, arbitrary expressions and oversized input",()=>{
 assert.throws(()=>evaluateWorkflowData({},{kind:"select",path:"/missing"}));
 assert.throws(()=>evaluateWorkflowData({},{kind:"select",path:"/__proto__"}));
 assert.throws(()=>evaluateWorkflowData({},{kind:"script",code:"eval('1')"}));
 assert.throws(()=>evaluateWorkflowData("x".repeat(256001),{kind:"select",path:""}));
 assert.equal(evaluateWorkflowData({x:null},{kind:"condition",test:{path:"/x",op:"exists"}}),true);
 assert.equal(evaluateWorkflowData({},{kind:"condition",test:{path:"/x",op:"ne",value:1}}),false);
});
test("UC03 imports scalar parameters and local definitions without granting execution",()=>{
 const doc={openapi:"3.1.0",components:{parameters:{id:{name:"id",in:"path",required:true,schema:{type:"integer"}}}},paths:{"/items/{id}":{parameters:[{$ref:"#/components/parameters/id"}],get:{parameters:[{name:"limit",in:"query",schema:{type:"integer"}}]}}}};
 const r=inspectOpenApi(doc);
 assert.equal(r.operations.length,1);assert.equal(r.operations[0]!.parameters.length,2);
 assert.equal(r.operations[0]!.executionAuthorized,false);assert.match(r.operations[0]!.schemaHash!,/^[a-f0-9]{64}$/);
});
test("UC03 reports unsupported external refs, missing path parameters, and alternate servers",()=>{
 const r=inspectOpenApi({openapi:"3.0.3",paths:{"/a":{get:{parameters:[{$ref:"https://example.test/param"}]}},"/b/{id}":{get:{}},"/c":{get:{servers:[{url:"https://example.test"}]}}}});
 assert.equal(r.operations.length,0);assert.equal(r.unsupported.length,3);
});
