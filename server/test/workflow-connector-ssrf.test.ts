import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { after,test } from "node:test";

// Same graph as workflow-connector-read, but WITHOUT ALLOW_PRIVATE_FETCH: the server's own network stays off limits.
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"sklubot-wf-ssrf-"));
process.env.SESSION_SECRET="wf-ssrf-secret-wf-ssrf-secret-12345";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.DEFAULT_MODEL="demo:demo";
for(const k of ["ALLOW_PRIVATE_FETCH","HOSTED_MODE","DATA_KEYS","DATA_KEY"])delete process.env[k];
const { users,bots }=await import("../src/store.js");
const { seal }=await import("../src/auth.js");
const { apiConnectors,approveConnector }=await import("../src/apiconnectors.js");
const { httpReadSchema }=await import("../src/universal-read-binding.js");
const { capabilityProjection }=await import("../src/universal-capabilities.js");
await import("../src/automations.js"); // creates the routine option tables
const { routines }=await import("../src/routines.js");
const { runDataRoutine,pinDataRoutine }=await import("../src/workflow-routine-runtime.js");
const { db }=await import("../src/db.js");
const { createWorkflowDraftStore }=await import("../src/workflow-draft-store.js");
const store=createWorkflowDraftStore(db);

let hits=0;
const server=createServer((_req,res)=>{hits++;res.writeHead(200,{"content-type":"application/json"}).end('{"secret":"internal"}');});
await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});

// A name that resolves to a private address is what DNS rebinding relies on: the check must happen at connection time.
for(const [label,name] of [["literal address","127.0.0.1"],["name resolving to loopback","localhost"]] as const)
test("WF read SSRF: a connector aimed at this machine's private network is never called by a scheduled read ("+label+")",async()=>{
 const owner=users.create(`wf-ssrf-${name}@example.test`,"Owner","x","en");
 const bot=bots.create(owner.id,{name:"SSRF"});
 let outcome="not created";
 try{
  const pending=apiConnectors.create(owner.id,bot.id,{name:"Internal",baseUrl:origin.replace("127.0.0.1",name)+"/v1",host:name,secret:"k",endpoints:[{method:"GET",path:"/items/{id}",description:"x"}]});
  outcome=approveConnector(owner.id,pending,seal("t")).ok?"approved":"refused at approval";
  if(outcome==="approved"){
   const conn=apiConnectors.owned(owner.id,pending.id)!;
   const cap=capabilityProjection([{adapter:"http",connectionId:conn.id,connectionName:conn.name,connectionState:"approved-not-tested",operation:"GET /items/{id}",schema:httpReadSchema(conn,"/items/{id}")!,effect:"read-declared"}])[0]!;
   store.create(owner.id,{id:"s1-"+label.replace(/[^a-z]/g,""),ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Read",config:{operation:{kind:"connector_read",capability_id:cap.id,schema_hash:cap.schemaHash,input:{id:"A_42"}}}},{id:"r",kind:"report",label:"Out"}],edges:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]});
   const r=routines.create(bot.id,{name:"ssrf",trigger:"cron",schedule:"0 * * * *",timezone:"UTC",prompt:"x",paused:true});
   const pinned=pinDataRoutine(r,bot,"s1-"+label.replace(/[^a-z]/g,"")+"@1");
   await assert.rejects(()=>runDataRoutine(r,bot,pinned),/refused, unavailable or failed/);
  }
 }catch(e){outcome="refused: "+(e as Error).message.slice(0,80);}
 assert.equal(hits,0,"the private address was never contacted ("+outcome+")");
 assert.equal(outcome,"approved","the run itself must be reached and refused by the network guard, not stopped earlier");
});
