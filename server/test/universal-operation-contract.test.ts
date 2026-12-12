import assert from "node:assert/strict";
import { test } from "node:test";
import { capabilityProjection, type CapabilitySource } from "../src/universal-capabilities.js";
import { describeOperation, preflightOperation } from "../src/universal-operation-contract.js";
const source:CapabilitySource={adapter:"mcp-remote",connectionId:"con-a",connectionName:"Example",connectionState:"connected",operation:"read",effect:"read-declared",schema:{type:"object",properties:{limit:{type:"integer",minimum:1,maximum:10,default:5,description:"private description"},tags:{type:"array",items:{type:"string"},maxItems:2}},required:["limit"]}};
const cap=capabilityProjection([source])[0]!;
test("UC04: contract fields and exact typed arguments can be prepared without granting execution",()=>{
 const d=describeOperation([source],cap.id);
 assert.deepEqual(d.fields,[{name:"limit",type:"integer",required:true},{name:"tags",type:"array",required:false}]);
 assert.ok(!JSON.stringify(d).includes("private description"));
 const p=preflightOperation([source],cap.id,cap.schemaHash!,{limit:3,tags:["a"]});
 assert.equal(p.valid,true);assert.equal(p.executionAuthorized,false);
});
test("UC04: rejects schema drift, disconnected operations, unknown or ambiguous references",()=>{
 assert.throws(()=>preflightOperation([source],cap.id,"old",{limit:3}));
 assert.throws(()=>preflightOperation([{...source,connectionState:"unknown"}],cap.id,cap.schemaHash!,{limit:3}));
 assert.throws(()=>describeOperation([],cap.id));
 assert.throws(()=>describeOperation([source,source],cap.id));
});
test("UC04: rejects coercion, extra fields, missing parameters and unsupported schema keywords",()=>{
 for(const args of [{limit:"3"},{limit:11},{limit:1,extra:true},{},{limit:1,tags:["a","b","c"]}])assert.throws(()=>preflightOperation([source],cap.id,cap.schemaHash!,args));
 const unsupported={...source,schema:{type:"object",properties:{x:{$ref:"#/x"}}}};
 assert.throws(()=>describeOperation([unsupported],cap.id));
});
