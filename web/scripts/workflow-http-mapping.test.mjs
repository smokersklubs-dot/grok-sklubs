import test from "node:test";
import assert from "node:assert/strict";
import { mapHttpJson, mapHttpQuery, observedHttpFields, staticHttpsAddress, workflowHttpMappingText } from "../src/lib/workflowHttpMapping.ts";

const source={nodeId:"source_1",label:"Previous block",fields:[{path:"/quantity",type:"nombre",sample:"12345"}]};
const ref="{{#source_1/quantity}}";
test("only complete observed fields with stable IDs, known type and valid pointer are selectable",()=>{
  assert.deepEqual(observedHttpFields([source]),[{nodeId:"source_1",label:"Previous block",path:"/quantity",type:"nombre",sample:"12345",reference:ref}]);
  for(const sample of [{...source,partial:true},{...source,nodeId:undefined},{...source,nodeId:"invalid/id"},{...source,fields:[{path:"/constructor",type:"nombre",sample:"1"}]},{...source,fields:[{path:"/x~5",type:"nombre",sample:"1"}]}])assert.deepEqual(observedHttpFields([sample]),[]);
  assert.equal(observedHttpFields([{...source,label:"Renamed"}])[0].reference,ref);
  assert.deepEqual(observedHttpFields([source,{...source,nodeId:"source_2"}]).map(x=>x.reference),[ref,"{{#source_2/quantity}}"]);
  assert.equal(observedHttpFields([{...source,label:"A/B"}])[0].reference,ref);
  assert.deepEqual(observedHttpFields([]),[]);
});
test("visual query insertion preserves literal authority and existing parameters; sample is never stored",()=>{
  const url=mapHttpQuery("https://api.example.test/v1?format=json","qty",ref);
  assert.equal(url,"https://api.example.test/v1?format=json&qty="+ref);
  assert.ok(staticHttpsAddress(url));
  assert.equal(mapHttpQuery(url,"other",ref),url+"&other="+ref);
  assert.ok(!url.includes("12345"));
  for(const bad of ["{{#source_1/site}}","https://{{#source_1/site}}/","https://user:pass@api.example.test","https://api.example.test\\@evil.test","http://api.example.test","https://api.example.test/#frag","https://api.example.test:{{/port}}/"])assert.throws(()=>mapHttpQuery(bad,"qty",ref));
  assert.throws(()=>mapHttpQuery(url,"qty",ref));
  assert.throws(()=>mapHttpQuery("https://api.example.test?%71ty=0","qty",ref));
  assert.throws(()=>mapHttpQuery("https://api.example.test","qty&x",ref));
});
test("JSON mapping records an exact whole-value reference without copying sample or overwriting input",()=>{
  const result=mapHttpJson('{"ready":true}',"quantity",ref);
  assert.deepEqual(JSON.parse(result),{ready:true,quantity:ref});
  assert.ok(!result.includes("12345"));
  for(const key of ["ready","constructor","__proto__",""])assert.throws(()=>mapHttpJson('{"ready":true}',key,ref));
  assert.throws(()=>mapHttpJson("[]","quantity",ref));
  assert.throws(()=>mapHttpJson("{}","quantity","{{@Previous block/quantity}}"),"new mapping must use ID, not label");
  assert.throws(()=>mapHttpJson("{}","quantity","{{#source_1/constructor}}"));
});
test("all ten mapping locales provide the complete field, destination and error texts",()=>{
  for(const lang of ["fr","en","de","es","it","pt","zh","ja","ar","hi"])assert.ok(Object.values(workflowHttpMappingText(lang)).every(x=>x.length>0),lang);
});
