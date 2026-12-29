import assert from "node:assert/strict";
import { test } from "node:test";
import { canBindConnector,connectorFieldValue,connectorScope,currentConnectorVerification,editConnectorField,matchesConnectorContract,normalizedConnectorArgs,parseConnectorArgs,validConnectorFields } from "../src/lib/workflowConnectorForm.ts";
const cap={id:"operation-a",connectionId:"connection-a",connectionState:"configured",adapter:"native",operation:"read",schemaHash:"hash-a",effect:"read-declared",executionAuthorized:false};
test("guided fields create typed arguments without inventing defaults",()=>{
 let args="{}";
 args=editConnectorField(args,{name:"limit",type:"integer",required:true},"3");
 args=editConnectorField(args,{name:"enabled",type:"boolean",required:false},"true");
 args=editConnectorField(args,{name:"tags",type:"array",required:false},'["a","b"]');
 assert.deepEqual(parseConnectorArgs(args),{limit:3,enabled:true,tags:["a","b"]});
 assert.equal(connectorFieldValue(args,{name:"limit",type:"integer",required:true}),"3");
 args=editConnectorField(args,{name:"tags",type:"array",required:false},"");
 assert.deepEqual(parseConnectorArgs(args),{limit:3,enabled:true});
 assert.throws(()=>editConnectorField(args,{name:"limit",type:"integer",required:true},"3.5"));
 assert.throws(()=>editConnectorField(args,{name:"enabled",type:"boolean",required:false},"yes"));
 assert.throws(()=>editConnectorField(args,{name:"payload",type:"object",required:true},"[]"));
});
test("no prototype keys, duplicate fields, unsupported schema or coerced root input",()=>{
 assert.throws(()=>parseConnectorArgs('{"__proto__":{}}'));
 assert.throws(()=>parseConnectorArgs('[]'));
 assert.equal(validConnectorFields([{name:"x",type:"string",required:true},{name:"x",type:"number",required:false}]),false);
 assert.equal(validConnectorFields([{name:"constructor",type:"string",required:true}]),false);
 assert.equal(validConnectorFields([{name:"nested",type:"unknown",required:true}]),false);
});
test("verification is scoped to account, agent, connection, schema, status, effect and exact arguments",()=>{
 const scope=connectorScope("owner","agent",cap);
 const receipt={scope,args:normalizedConnectorArgs('{"limit":3}')};
 assert.equal(currentConnectorVerification(receipt,scope,'{ "limit": 3 }'),true);
 for(const changed of [
   connectorScope("other","agent",cap),connectorScope("owner","other",cap),connectorScope("owner","agent",{...cap,connectionId:"connection-b"}),
   connectorScope("owner","agent",{...cap,schemaHash:"hash-b"}),connectorScope("owner","agent",{...cap,connectionState:"disconnected"}),
   connectorScope("owner","agent",{...cap,effect:"write-declared"})
 ])assert.equal(currentConnectorVerification(receipt,changed,'{"limit":3}'),false);
 assert.equal(currentConnectorVerification(receipt,scope,'{"limit":4}'),false);
 assert.equal(currentConnectorVerification(receipt,scope,'{'),false);
 assert.equal(matchesConnectorContract("owner","agent",cap,{...cap,connectionId:"connection-b"}),false);
});
test("only currently available reads can be bound; metadata alone grants no permission",()=>{
 assert.equal(canBindConnector(cap),true);
 assert.equal(canBindConnector({...cap,effect:"write-declared"}),false);
 assert.equal(canBindConnector({...cap,effect:"unknown"}),false);
 assert.equal(canBindConnector({...cap,connectionState:"disconnected"}),false);
 assert.equal(canBindConnector({...cap,schemaHash:null}),false);
 assert.equal(canBindConnector({...cap,adapter:"http",connectionState:"approved-not-tested"}),true);
 assert.equal(canBindConnector({...cap,adapter:"mcp-remote",connectionState:"approved-not-tested"}),false);
});
