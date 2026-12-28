import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { after,test } from "node:test";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-wf-write-"));
process.env.SESSION_SECRET="fixture-workflow-write-not-a-real-secret";
process.env.WORKFLOW_NATIVE_WRITE_ENABLED="1";process.env.WORKFLOW_SHEETS_APPEND_ENABLED="1";process.env.NO_SCHEDULER="1";process.env.ALLOW_PRIVATE_FETCH="1";process.env.COMPUTER="browser";process.env.DEFAULT_MODEL="demo:demo";
delete process.env.DB_PATH;
for(const k of ["HOSTED_MODE","DATA_KEYS","DATA_KEY","AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS"])delete process.env[k];
const {users,bots,policies}=await import("../src/store.js");
const {seal}=await import("../src/auth.js");
const {q,db}=await import("../src/db.js");
const {accounts,clients}=await import("../src/native/accounts.js");
const {runWorkflow,workflowRuns}=await import("../src/workflow-runner.js");
const {writeApprovals}=await import("../src/workflow-write-approvals.js");
const {universalCapabilitySources}=await import("../src/universal-capability-source.js");
const {capabilityProjection}=await import("../src/universal-capabilities.js");
const {createWorkflowDraftStore}=await import("../src/workflow-draft-store.js");
const store=createWorkflowDraftStore(db);
const owner=users.create("wf-write-owner@example.test","Owner","fixture","en");
const other=users.create("wf-write-other@example.test","Other","fixture","en");
const bot=bots.create(owner.id,{name:"Fixture"});
const acc=accounts.create(owner.id,"gsheets","fixture");
clients.set(owner.id,"google",{clientId:"fixture-client",clientSecret:"fixture-secret"});
q.run("UPDATE native_accounts SET status='ready',identity=?,tokens_enc=? WHERE id=?","fixture@example.test",seal(JSON.stringify({access:"fixture-access",scopes:["https://www.googleapis.com/auth/spreadsheets"]})),acc.id);
const cap=capabilityProjection(universalCapabilitySources(owner.id,bot.id).filter(s=>s.adapter==="native"&&s.operation==="sheet_append"))[0]!;
policies.set(owner.id,acc.name+": sheet_append","needs_approval");
let writes=0,mode:"ok"|"unknown"="ok";
const server=createServer(async(req,res)=>{
 if(req.headers.authorization!=="Bearer fixture-access"){res.writeHead(401).end();return;}
 res.setHeader("content-type","application/json");
 const u=new URL(req.url!,"http://fixture");
 if(req.method==="GET"&&u.pathname.includes("/values/")){res.end(JSON.stringify({range:"Test!A1:C100",majorDimension:"ROWS",values:[["hello",3,true]]}));return;}
 if(req.method==="POST"&&u.pathname.endsWith(":append")){
  writes++;let data="";for await(const c of req)data+=c.toString();assert.equal(u.searchParams.get("valueInputOption"),"RAW");assert.equal(u.searchParams.get("insertDataOption"),"INSERT_ROWS");assert.deepEqual(JSON.parse(data),{majorDimension:"ROWS",values:[["=literal","ok"]]});
  if(mode==="unknown"){res.writeHead(500).end("{}");return;}
  res.end(JSON.stringify({spreadsheetId:"fixture-abc",updates:{updatedRange:"Test!A8:B8",updatedColumns:2,updatedRows:1,updatedCells:2,updatedData:{values:[["=literal","ok"]]}}}));return;
 }
 res.writeHead(404).end();
});
await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
process.env.GOOGLE_API_URL="http://127.0.0.1:"+(server.address() as {port:number}).port;
after(()=>{server.closeAllConnections();server.close();db.close();});
let n=0;
function draft(){
 const d:any={id:"wc"+(++n),ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"Input",config:{input:{rows:[["=literal","ok"]]}}},{id:"w",kind:"action",label:"Label",config:{operation:{kind:"connector_write",bot_id:bot.id,capability_id:cap.id,schema_hash:cap.schemaHash,input:{spreadsheet_id:"fixture-abc",range:"Test!A1:C100",values:"{{#s/rows}}"}}}},{id:"r",kind:"report",label:"Report"}],edges:[{id:"e1",source:"s",target:"w"},{id:"e2",source:"w",target:"r"}]};
 store.create(owner.id,d);return d;
}
const card=(d:any)=>writeApprovals.list(owner.id,"pending").find(a=>a.draftId===d.id)!;
test("Sheets local pinned append requires exact approval, one POST, and verifies provider row receipt",async()=>{
 const d=draft(),run=await runWorkflow(d,owner.id,{source:"manual",revision:1});assert.equal(run.status,"awaiting_approval",run.error);assert.equal(writes,0);
 const a=card(d);await assert.rejects(()=>writeApprovals.decide(other.id,a.id,"approve"));
 const decided=await Promise.allSettled([writeApprovals.decide(owner.id,a.id,"approve"),writeApprovals.decide(owner.id,a.id,"approve")]);assert.equal(decided.filter(r=>r.status==="fulfilled").length,1);
 const result=workflowRuns.get(owner.id,run.id)!;assert.equal(result.status,"ok",result.error);assert.equal(writes,1);
});
test("Sheets scope downgrade after approval blocks append",async()=>{
 const d=draft(),run=await runWorkflow(d,owner.id,{source:"manual",revision:1});assert.equal(run.status,"awaiting_approval",run.error);
 q.run("UPDATE native_accounts SET tokens_enc=? WHERE id=?",seal(JSON.stringify({access:"fixture-access",scopes:["https://www.googleapis.com/auth/spreadsheets.readonly"]})),acc.id);
 await writeApprovals.decide(owner.id,card(d).id,"approve");assert.equal(writes,1);assert.equal(workflowRuns.get(owner.id,run.id)?.status,"error");
});
test("Sheets read returns typed cells and scope downgrade removes append capability, foreign agent refused",async()=>{
 const {runNativeTool,nativeToolsFor}=await import("../src/native/tools.js");
 const foreignBot=bots.create(other.id,{name:"Foreign"});
 const entries=nativeToolsFor(owner.id).filter(e=>e.accountId===acc.id);
 assert.deepEqual(entries.map(e=>e.action),["sheet_values"]);
 assert.ok(!nativeToolsFor(other.id).some(e=>e.accountId===acc.id));
 const out=await runNativeTool(acc.id,"sheet_values",{spreadsheet_id:"fixture-abc",range:"Test!A1:C100"},{botId:bot.id});
 assert.deepEqual(JSON.parse(JSON.stringify(out.structured?.value)),{spreadsheetId:"fixture-abc",range:"Test!A1:C100",values:[["hello",3,true]]});
 await assert.rejects(runNativeTool(acc.id,"sheet_values",{spreadsheet_id:"fixture-abc",range:"Test!A1:C100"},{botId:foreignBot.id}));
});
