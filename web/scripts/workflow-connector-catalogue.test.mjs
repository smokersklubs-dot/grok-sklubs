import assert from "node:assert/strict";
import { test } from "node:test";
import { canBindConnector,connectorAccess,connectorConnectionKey,connectorArgumentIssues,groupConnectorCapabilities,filterConnectorCapabilities,validConnectorCatalogue,parseConnectorArgs } from "../src/lib/workflowConnectorForm.ts";
const cap={id:"read",connectionId:"a",connectionName:"Équipe Gmail",connectionState:"configured",adapter:"native",operation:"mail_search",schemaHash:"hash",effect:"read-declared",executionAuthorized:false};
const unknown={...cap,id:"unknown",operation:"mail_send",effect:"unknown"};
const pending={...cap,id:"pending",connectionId:"b",connectionName:"Service non prêt",connectionState:"pending",adapter:"http",operation:"GET /users"};
const pilot={...cap,id:"write",operation:"mail_label",effect:"write-declared",workflowWrite:{kind:"connector_write",state:"pilot-unverified",requiresApproval:true,executionAuthorized:false,fields:[{name:"id",type:"string",required:true},{name:"add",type:"array",required:true}],restriction:"gmail-user-label-add-only"}};
const again={...cap,id:"mcp",adapter:"mcp-remote",operation:"read_stored"};
test("catalogue rejects unknown execution authority, ambiguous IDs and malformed operations",()=>{
 const catalogue={operations:[cap,unknown,pending,pilot,again],executionAuthorized:false,truncated:false};
 assert.equal(validConnectorCatalogue(catalogue),true);
 assert.equal(validConnectorCatalogue({...catalogue,executionAuthorized:true}),false);
 assert.equal(validConnectorCatalogue({...catalogue,operations:[cap,cap]}),false);
 assert.equal(validConnectorCatalogue({...catalogue,operations:[{...cap,executionAuthorized:true}]}),false);
 assert.equal(validConnectorCatalogue({...catalogue,operations:[{...cap,connectionName:"",adapter:"unknown"}]}),false);
});
test("search is accent/case-insensitive; connection identity includes adapter and cannot cross scopes",()=>{
 const list=[cap,unknown,pending,pilot,again];
 assert.deepEqual(filterConnectorCapabilities(list,"equipe GMAIL","all","all").map(x=>x.id),["read","unknown","write","mcp"]);
 assert.deepEqual(filterConnectorCapabilities(list,"","reads",connectorConnectionKey(cap)).map(x=>x.id),["read"]);
 assert.deepEqual(filterConnectorCapabilities(list,"","unavailable","all").map(x=>x.id),["unknown","pending","write"]);
 const grouped=groupConnectorCapabilities(list);assert.equal(grouped.length,3);assert.equal(grouped.find(g=>g.key===connectorConnectionKey(cap)).operations.length,3);
 assert.notEqual(connectorConnectionKey(cap),connectorConnectionKey(again));
});
test("write pilot remains visible but cannot bind a read or a write action",()=>{
 assert.equal(connectorAccess(cap),"read");
 assert.equal(connectorAccess(unknown),"unavailable");
 assert.equal(connectorAccess(pending),"unavailable");
 assert.equal(connectorAccess(pilot),"pilot-write");
 assert.equal(connectorAccess({...pilot,workflowWrite:{...pilot.workflowWrite,state:"not-enabled"}}),"disabled-write");
 assert.equal(connectorAccess({...pilot,operation:"mail_send"}),"unavailable");
 assert.equal(connectorAccess({...pilot,workflowWrite:{...pilot.workflowWrite,executionAuthorized:true}}),"unavailable");
 assert.equal(canBindConnector(pilot),false);
});
test("raw and guided preflight reject unknown, missing, malformed or nested unsafe values",()=>{
 const fields=[{name:"limit",type:"integer",required:true},{name:"data",type:"object",required:false}];
 assert.deepEqual(connectorArgumentIssues("{}",fields),{invalidJson:false,missing:["limit"],unknown:[],invalid:[]});
 assert.deepEqual(connectorArgumentIssues('{"limit":1,"other":"x"}',fields).unknown,["other"]);
 assert.deepEqual(connectorArgumentIssues('{"limit":1.5}',fields).invalid,["limit"]);
 assert.equal(connectorArgumentIssues('{"limit":1,"data":{"__proto__":{}}}',fields).invalidJson,true);
 assert.equal(connectorArgumentIssues('{"limit":1,"data":{"value":true}}',fields).invalidJson,false);
 assert.throws(()=>parseConnectorArgs('{"data":{"constructor":{}}}'));
});
