import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { after,test } from "node:test";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-wf-write-"));
process.env.SESSION_SECRET="fixture-workflow-write-not-a-real-secret";
process.env.WORKFLOW_NATIVE_WRITE_ENABLED="1";process.env.NO_SCHEDULER="1";process.env.ALLOW_PRIVATE_FETCH="1";process.env.COMPUTER="browser";process.env.DEFAULT_MODEL="demo:demo";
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
const acc=accounts.create(owner.id,"gmail","fixture");
clients.set(owner.id,"google",{clientId:"fixture-client",clientSecret:"fixture-secret"});
q.run("UPDATE native_accounts SET status='ready',identity=?,tokens_enc=? WHERE id=?","fixture@example.test",seal(JSON.stringify({access:"fixture-access"})),acc.id);
const cap=capabilityProjection(universalCapabilitySources(owner.id,bot.id).filter(s=>s.adapter==="native"&&s.operation==="mail_label"))[0]!;
policies.set(owner.id,acc.name+": mail_label","needs_approval");
let writes=0,labelReads=0,mode:"ok"|"unknown"|"revoke-lecture"|"revoke-discret"="ok";
const server=createServer(async(req,res)=>{
 if(req.headers.authorization!=="Bearer fixture-access"){res.writeHead(401).end();return;}
 res.setHeader("content-type","application/json");
 const u=new URL(req.url!,"http://fixture");
 if(req.method==="GET"&&u.pathname.endsWith("/labels")){labelReads++;if(mode==="revoke-lecture"||mode==="revoke-discret")bots.patch(bot.id,{character:{permissionPreset:mode.slice(7)}});res.end(JSON.stringify({labels:[{id:"Label_42",type:"user"}]}));return;}
 if(req.method==="POST"&&u.pathname.endsWith("/messages/m1/modify")){
  writes++;let data="";for await(const c of req)data+=c.toString();assert.deepEqual(JSON.parse(data),{addLabelIds:["Label_42"]});
  if(mode==="unknown"){res.writeHead(500).end("{}");return;}
  res.end(JSON.stringify({id:"m1",labelIds:["Label_42"]}));return;
 }
 res.writeHead(404).end();
});
await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
process.env.GOOGLE_API_URL="http://127.0.0.1:"+(server.address() as {port:number}).port;
after(()=>{server.closeAllConnections();server.close();db.close();});
let n=0;
function draft(){
 const d:any={id:"wc"+(++n),ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"Input",config:{input:{message:"m1",labels:["Label_42"]}}},{id:"w",kind:"action",label:"Label",config:{operation:{kind:"connector_write",bot_id:bot.id,capability_id:cap.id,schema_hash:cap.schemaHash,input:{id:"{{#s/message}}",add:"{{#s/labels}}"}}}},{id:"r",kind:"report",label:"Report"}],edges:[{id:"e1",source:"s",target:"w"},{id:"e2",source:"w",target:"r"}]};
 store.create(owner.id,d);return d;
}
const card=(d:any)=>writeApprovals.list(owner.id,"pending").find(a=>a.draftId===d.id)!;
test("native pinned label: owner approval, resolved mapping, same account and revision, one verified response",async()=>{
 const d=draft(),run=await runWorkflow(d,owner.id,{source:"manual",revision:1}),before=writes;
 assert.equal(run.status,"awaiting_approval",run.error);assert.equal(writes,0);
 const a=card(d);assert.equal(a.method,"CONNECTOR_WRITE");
 await assert.rejects(()=>writeApprovals.decide(other.id,a.id,"approve"),/introuvable/);
 const outcome=await Promise.allSettled([writeApprovals.decide(owner.id,a.id,"approve"),writeApprovals.decide(owner.id,a.id,"approve")]);
 assert.equal(outcome.filter(x=>x.status==="fulfilled").length,1);
 const result=workflowRuns.get(owner.id,run.id)!;assert.equal(result.status,"ok",result.error);
 assert.deepEqual(JSON.parse(result.result!),{messageId:"m1",addedLabelIds:["Label_42"],verified:true});
 assert.equal(writes,before+1);
});
test("native blocked permissions and rotated credentials stop before any provider write",async()=>{
 for(const revoke of [()=>policies.set(owner.id,acc.name+": mail_label","blocked"),()=>q.run("UPDATE native_accounts SET tokens_enc=? WHERE id=?",seal(JSON.stringify({access:"fixture-access"})),acc.id)]){
  const d=draft(),r=await runWorkflow(d,owner.id,{source:"schedule",revision:1}),before=writes;
  revoke();await writeApprovals.decide(owner.id,card(d).id,"approve");
  assert.equal(workflowRuns.get(owner.id,r.id)?.status,"error");assert.equal(writes,before);
  policies.set(owner.id,acc.name+": mail_label","needs_approval");
 }
});
test("native uncertain provider result never replays or continues",async()=>{
 const d=draft(),r=await runWorkflow(d,owner.id,{source:"webhook",revision:1}),a=card(d),before=writes;
 mode="unknown";try{const result=await writeApprovals.decide(owner.id,a.id,"approve");assert.equal(result.status,"uncertain");}
 finally{mode="ok";}
 assert.equal(writes,before+1);assert.equal(workflowRuns.get(owner.id,r.id)?.status,"error");
 await assert.rejects(()=>writeApprovals.decide(owner.id,a.id,"approve"));assert.equal(writes,before+1);
});

test("native label never writes if the owner disables apps via a preset during the provider label lookup",async()=>{
 for(const preset of ["lecture","discret"] as const){
  const d=draft(),r=await runWorkflow(d,owner.id,{source:"manual",revision:1}),before=writes,reads=labelReads;assert.equal(r.status,"awaiting_approval",r.error);
  mode=`revoke-${preset}`;
  try {await writeApprovals.decide(owner.id,card(d).id,"approve");assert.equal(labelReads,reads+1,"preliminary read actually happened");assert.equal(writes,before,"no POST after the permission was withdrawn");assert.equal(workflowRuns.get(owner.id,r.id)?.status,"error");}
  finally{mode="ok";bots.patch(bot.id,{character:{permissionPreset:"standard"}});}
 }
});
