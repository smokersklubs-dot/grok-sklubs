import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { WorkflowDraft } from "../src/workflow-draft.js";

process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"sklubot-wf-reception-"));
process.env.SESSION_SECRET="wf-reception-secret-wf-reception-secret";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
process.env.OPEN_SIGNUP="1";
process.env.EMAIL_VERIFICATION="0";
process.env.DEFAULT_MODEL="demo:demo";
for(const k of ["AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS","MAX_BOTS","BOT_PARALLEL_TASKS","HOSTED_MODE","ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE","DATA_KEYS","DATA_KEY"])delete process.env[k];
const {api}=await import("../src/routes.js");
const {routines,runs}=await import("../src/routines.js");
const {dueRoutine}=await import("../src/scheduler.js");
const jars:Record<string,string>={};
async function call(who:string,method:string,url:string,body?:unknown){
 const res=await api.request(url,{method,headers:{"content-type":"application/json",origin:"http://localhost",host:"localhost",cookie:jars[who]??""},body:body===undefined?undefined:JSON.stringify(body)});
 const cookie=res.headers.get("set-cookie");if(cookie)jars[who]=cookie.split(";")[0]!;
 return {status:res.status,json:await res.json() as any};
}
async function waitForDone(id:string){
 const start=Date.now();
 while(Date.now()-start<5000){
  const done=runs.list(id).find(r=>r.status==="done");
  if(done)return done;
  if(runs.list(id).some(r=>r.status==="error"))throw Error("Native routine failed: "+runs.list(id)[0]?.note);
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw Error("Native routine did not finish.");
}
test("WF native: owner session, pinned activation, due slot, receipt, isolation and revocation",async()=>{
 await call("a","POST","/auth/signup",{email:"wf-owner@example.com",name:"WF Owner",password:"password-1",locale:"en"});
 await call("b","POST","/auth/signup",{email:"wf-other@example.com",name:"WF Other",password:"password-1",locale:"en"});
 const botsA=await call("a","GET","/bots");
 assert.equal(botsA.status,200);
 const bot=botsA.json.bots.find((b:any)=>b.kind==="agent");
 assert.ok(bot,"owner has an agent");
 const graph:WorkflowDraft={id:"reception",ownerId:"ignored",version:1,status:"draft",nodes:[
  {id:"start",kind:"trigger",label:"Input",config:{input:{total:42}}},
  {id:"report",kind:"report",label:"Report"}
 ],edges:[{id:"edge",source:"start",target:"report"}]};
 const created=await call("a","POST","/workflow-drafts",graph);
 assert.equal(created.status,201);
 const createUrl="/bots/"+bot.id+"/workflow-routine";
 const settings={name:"WF acceptance",schedule:"0 * * * *",timezone:"UTC",target:"reception@1"};
 const count=routines.forBot(bot.id).length;
 assert.equal((await call("b","POST",createUrl,settings)).status,404);
 assert.equal((await call("a","POST",createUrl,{...settings,schedule:"* * * * *"})).status,400);
 assert.equal((await call("a","POST",createUrl,{...settings,target:"missing@1"})).status,400);
 assert.equal(routines.forBot(bot.id).length,count);
 const binding=await call("a","POST",createUrl,settings);
 assert.equal(binding.status,201);
 const routine=binding.json.routine as {id:string;enabled:boolean};
 assert.equal(routine.enabled,false);
 const target=binding.json.automation.target as string;
 assert.match(target,/^reception@1@[a-f0-9]{64}$/);
 const control="/routines/"+routine.id+"/automation/enabled";
 assert.equal((await call("b","PATCH",control,{enabled:true,expectedTarget:target})).status,404);
 assert.equal((await call("a","PATCH",control,{enabled:true,expectedTarget:"wrong"})).status,409);
 assert.equal((await call("a","PATCH",control,{enabled:true,expectedTarget:target})).status,200);
 assert.equal((await call("a","PUT","/routines/"+routine.id+"/automation",{mode:"notice",target:"change"})).status,409);
 const slot=Math.floor(Date.now()/3600000)*3600000;
 assert.equal(await dueRoutine(routines.byId(routine.id)!,slot),"fired");
 const receipt=await waitForDone(routine.id);
 assert.match(receipt.note,/result SHA-256 [a-f0-9]{64}/);
 assert.ok(receipt.note.endsWith("; revision "+target));
 assert.equal(await dueRoutine(routines.byId(routine.id)!,slot),"claimed");
 assert.equal(runs.list(routine.id).filter(r=>r.status==="done").length,1);
 const history=await call("a","GET","/routines/"+routine.id+"/runs");
 assert.equal(history.status,200);
 assert.equal(history.json.runs[0].id,receipt.id);
 const nodesUrl="/routines/"+routine.id+"/runs/"+receipt.id+"/nodes";
 const observed=await call("a","GET",nodesUrl);
 assert.equal(observed.status,200);
 assert.equal(observed.json.observed,"after-the-fact");
 assert.deepEqual(observed.json.nodes.map((n:any)=>[n.nodeId,n.state]),[["start","done"],["report","done"]]);
 for(const n of observed.json.nodes)assert.deepEqual(Object.keys(n).sort(),["at","nodeId","state"],"a node observation carries ids, state and time only, never data");
 assert.equal((await call("b","GET",nodesUrl)).status,404);
 const resultUrl="/routines/"+routine.id+"/automation/result/"+receipt.id;
 const result=await call("a","GET",resultUrl);
 assert.equal(result.status,200);
 assert.equal(result.json.reconstructed,true);
 assert.deepEqual(result.json.result,{total:42});
 assert.ok(receipt.note.includes(result.json.sha256));
 assert.equal((await call("b","GET",resultUrl)).status,404);
 assert.equal((await call("b","GET","/routines/"+routine.id+"/runs")).status,404);
 assert.equal((await call("a","PATCH",control,{enabled:false,expectedTarget:target})).status,200);
 const edit=await call("a","PUT","/workflow-drafts/reception",{expectedRevision:1,draft:{...created.json.item.draft,nodes:graph.nodes.map(n=>n.id==="start"?{...n,config:{input:{total:1}}}:n)}});
 assert.equal(edit.status,200);
 assert.equal((await call("a","GET",resultUrl)).status,409);
 assert.equal((await call("a","PATCH",control,{enabled:true,expectedTarget:target})).status,409);
 assert.equal(routines.byId(routine.id)!.enabled,false);
});
