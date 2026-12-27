import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { WorkflowDraft, WorkflowNode } from "../src/workflow-draft.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-mixed-workflow-"));
process.env.SESSION_SECRET="fixture-workflow-mixed-only";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.DEFAULT_MODEL="mixx:mixx-1";process.env.FIRST_REPLY_RESCUE_SEC="0";process.env.STALL_NOTICE_MIN="0";
for(const k of ["AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS","MAX_BOTS","BOT_PARALLEL_TASKS","HOSTED_MODE"])delete process.env[k];
const {registerProvider}=await import("../src/llm/index.js");
const {api}=await import("../src/routes.js");
const {users,bots}=await import("../src/store.js");
const {createSession}=await import("../src/auth.js");
const {db}=await import("../src/db.js");
const {chantiers,tasks,attempts,decisions}=await import("../src/chantiers.js");
const {approveChantier,answerDecision}=await import("../src/chantierrunner.js");
const {readLibraryFile,saveFile}=await import("../src/computer.js");
const {createWorkflowDraftStore}=await import("../src/workflow-draft-store.js");
const {readMixedResult,encodeMixedResult,MIXED_RESULT_FILE}=await import("../src/workflow-mixed-contract.js");
let workerId="",workCalls=0,fixtureError:unknown=null;
registerProvider({id:"mixx",label:"Fixture only",models:["mixx-1"],available:()=>true,async runTurn(req:TurnRequest):Promise<TurnResult>{
 const usage={inputTokens:1,outputTokens:1,cachedTokens:0};
 const done=(content:Block[]):TurnResult=>({content,stopReason:content.some(b=>b.type==="tool_use")?"tool_use":"end",model:"mixx-1",usage});
 const last=req.messages.at(-1)!;
 if(last.content.some(b=>b.type==="tool_result"))return done([{type:"text",text:"Done"}]);
 const all=req.messages.flatMap(m=>m.content).filter(b=>b.type==="text").map(b=>(b as {text:string}).text).join("\n");
 const attempt=all.match(/attempt "(att[A-Za-z0-9_-]+)"/)?.[1];
 const dir=all.match(/under "(chantiers\/[^"]+)\/"/)?.[1];
 const input=all.match(/- (chantiers\/[^\s]+)\/ — .*verified files/)?.[1];
 if(!attempt||!dir||!input)return done([{type:"text",text:"No workflow fixture"}]);
 try{
  workCalls++;
  const upstream=readLibraryFile(workerId,input+"/"+MIXED_RESULT_FILE);
  const nonce=(JSON.parse(upstream.toString("utf8")) as {attempt:string}).attempt;
  assert.deepEqual(JSON.parse(JSON.stringify(readMixedResult(upstream,nonce))),[{n:1,keep:true}]);
  saveFile(workerId,dir+"/"+MIXED_RESULT_FILE,encodeMixedResult([{n:8},{n:9}],attempt).toString("utf8"));
 }catch(e){fixtureError=e;return done([{type:"text",text:"Fixture failed"}]);}
 return done([{type:"tool_use",id:"complete-fixture",name:"goal_update",input:{status:"complete",summary:"Fixture JSON ready",evidence:"structured output written"}}]);
}});
async function waitFor(probe:()=>boolean,label:string){
 for(let i=0;i<500;i++){if(fixtureError)throw fixtureError;if(probe())return;await new Promise(r=>setTimeout(r,30));}
 throw Error("Timeout: "+label);
}
test("approved native mixed workflow executes local filter, one fake agent, actual gate, local map and report",async()=>{
 const owner=users.create("mixed-owner@test.example","Owner","fixture","fr");
 const worker=bots.create(owner.id,{name:"Fixture agent"});workerId=worker.id;
 const nodes:WorkflowNode[]=[
  {id:"start",kind:"trigger",label:"Input",config:{input:[{n:1,keep:true},{n:2,keep:false}]}},
  {id:"filter",kind:"action",label:"Keep",config:{operation:{kind:"filter",test:{path:"/keep",op:"eq",value:true}}}},
  {id:"ai",kind:"agent",label:"Classify",agentId:worker.id},
  {id:"gate",kind:"approval",label:"Confirm"},
  {id:"map",kind:"action",label:"Map",config:{operation:{kind:"map",fields:{value:"/n"}}}},
  {id:"end",kind:"report",label:"Output"}];
 const draft:WorkflowDraft={id:"mix-native",ownerId:owner.id,version:1,status:"draft",nodes,edges:nodes.slice(1).map((n,i)=>({id:"e"+i,source:nodes[i]!.id,target:n.id}))};
 createWorkflowDraftStore(db).create(owner.id,draft);
 const res=await api.request("/workflow-drafts/"+draft.id+"/chantier-proposal",{method:"POST",headers:{"content-type":"application/json",cookie:"sklubot_session="+createSession(owner.id).token},body:JSON.stringify({expectedRevision:1})});
 assert.equal(res.status,201,await res.clone().text());
 const {chantierId}=await res.json() as {chantierId:string};
 assert.equal(workCalls,0);assert.equal(tasks.of(chantierId).length,0);
 const project=chantiers.owned(owner.id,chantierId)!;const plan=structuredClone(project.plan!);plan.unknowns[0]!.answer="Approved fixture, no live external actions.";
 assert.deepEqual(approveChantier(owner.id,chantierId,plan),[]);
 await waitFor(()=>tasks.get(chantierId,"wf-3")?.state==="blocked","gate");
 assert.equal(workCalls,1);assert.equal(tasks.get(chantierId,"wf-4")?.state,"waiting");
 assert.equal(attempts.last(chantierId,"wf-1")?.goalId,null);assert.ok(attempts.last(chantierId,"wf-2")?.goalId);
 const gate=decisions.openFor(chantierId,"wf-3")[0]!;answerDecision(owner.id,chantierId,gate.id,"accept");
 await waitFor(()=>chantiers.byId(chantierId)?.status==="done","mixed result");
 const finalAttempt=attempts.last(chantierId,"wf-5")!;
 assert.equal(finalAttempt.goalId,null);assert.equal(finalAttempt.costUsd,0);
 assert.deepEqual(JSON.parse(JSON.stringify(readMixedResult(readLibraryFile(worker.id,"chantiers/"+chantierId+"/wf-5/"+MIXED_RESULT_FILE),finalAttempt.id))),[{value:8},{value:9}]);
 assert.equal(workCalls,1);
});
