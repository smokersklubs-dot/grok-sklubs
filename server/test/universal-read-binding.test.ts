import assert from "node:assert/strict";
import { test } from "node:test";
import { bindUniversalRead,httpReadSchema,staticReadPath } from "../src/universal-read-binding.js";
import { capabilityProjection,type CapabilitySource } from "../src/universal-capabilities.js";
const schema={type:"object",properties:{limit:{type:"integer"}},required:["limit"]};
const remote:CapabilitySource={adapter:"mcp-remote",connectionId:"c",connectionName:"App",connectionState:"connected",operation:"read",effect:"read-declared",schema};
const inv={builtin:new Map<string,unknown>(),remote:new Map([["app_read",{connectorId:"c",remoteName:"read",readOnly:true}]]),tools:[{name:"app_read",inputSchema:schema}]};
test("UC04.6 binds a declared MCP read to the exact tool in the native turn",()=>{
 const cap=capabilityProjection([remote])[0]!;
 const b=bindUniversalRead([remote],cap.id,cap.schemaHash!,{limit:2},inv);
 assert.equal(b.name,"app_read");assert.equal(b.input.limit,2);
 assert.throws(()=>bindUniversalRead([remote],cap.id,cap.schemaHash!,{limit:"2"},inv));
 assert.throws(()=>bindUniversalRead([remote],cap.id,cap.schemaHash!,{limit:2},{...inv,remote:new Map()}));
 assert.throws(()=>bindUniversalRead([{...remote,effect:"write-declared"}],cap.id,cap.schemaHash!,{limit:2},inv));
 assert.throws(()=>bindUniversalRead([remote],cap.id,cap.schemaHash!,{limit:2},{...inv,tools:[{name:"app_read",inputSchema:{type:"object"}}]}));
});
test("UC04.6 static HTTP binding pins the connection and rejects arbitrary paths",()=>{
 const conn={id:"api-a",name:"API",baseUrl:"https://example.test/v1",host:"example.test",secret:"key-ref",status:"active",endpoints:[{method:"GET",path:"/items"}]};
 const schema=httpReadSchema(conn,"/items")!;
 const source:CapabilitySource={adapter:"http",connectionId:conn.id,connectionName:conn.name,connectionState:"approved-not-tested",operation:"GET /items",effect:"read-declared",schema};
 const cap=capabilityProjection([source])[0]!;
 const i={...inv,builtin:new Map([["api_get",{}]])};
 assert.deepEqual(bindUniversalRead([source],cap.id,cap.schemaHash!,{},i).input,{connector:"API",connector_id:"api-a",endpoint_hash:cap.schemaHash,path:"/items"});
 assert.throws(()=>bindUniversalRead([source],cap.id,cap.schemaHash!,{path:"/other"},i));
 assert.notDeepEqual(httpReadSchema({...conn,baseUrl:"https://other.test"},"/items"),schema);
 for(const p of ["/../x","//host","/a/./b","/a?x=1","/a/%2e","/items/{id}"])assert.equal(staticReadPath(p),false);
});
test("UC04.6 rejects ambiguous tools and local command execution",()=>{
 const cap=capabilityProjection([remote])[0]!;
 assert.throws(()=>bindUniversalRead([remote],cap.id,cap.schemaHash!,{limit:2},{...inv,remote:new Map([...inv.remote,["other",{connectorId:"c",remoteName:"read",readOnly:true}]])}));
 const local:CapabilitySource={...remote,adapter:"mcp-local"};
 const l=capabilityProjection([local])[0]!;
 assert.throws(()=>bindUniversalRead([local],l.id,l.schemaHash!,{limit:2},inv));
});
