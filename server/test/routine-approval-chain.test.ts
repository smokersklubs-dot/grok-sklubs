import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { test, after } from "node:test";
process.env.DATA_DIR=mkdtempSync(path.join(process.cwd(),".routine-approval-test-"));
process.env.SESSION_SECRET="test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
process.env.SHELL_ENABLED="1";
process.env.APPROVAL_EXPIRE_MIN="0.001";
const {q}=await import("../src/db.js");
const {users,bots}=await import("../src/store.js");
const {routines,runs}=await import("../src/routines.js");
const {setRoutineAutomation}=await import("../src/automations.js");
const {registerProvider}=await import("../src/llm/index.js");
const {fireRoutine}=await import("../src/scheduler.js");
const {pendingTry}=await import("../src/routinepacing.js");
const {decideApproval,isRunning}=await import("../src/agent/loop.js");
import type {LlmProvider} from "../src/llm/types.js";
const use={inputTokens:1,outputTokens:1,cachedTokens:0};
registerProvider({id:"routine-fixture",label:"Fixture",models:["fake-1"],available:()=>true,async runTurn(req){
 const results=req.messages.at(-1)?.content.filter(c=>c.type==="tool_result")??[];
 if(results.length)return {content:[{type:"text",text:"Fixture report after approval."}],stopReason:"end",model:req.model,usage:use};
 return {content:[{type:"tool_use",id:"call-fixture",name:"shell_run",input:{command:JSON.stringify(req.messages).includes("A-allow_fail")?"exit 7":"echo approval-fixture"}}],stopReason:"tool_use",model:req.model,usage:use};
}} satisfies LlmProvider);
const owner=users.create("owner@example.test","Owner","unused","en"),other=users.create("other@example.test","Other","unused","en");
const create=(name:string)=>{const bot=bots.create(owner.id,{name,hidden:true,model:"routine-fixture:fake-1"});return routines.create(bot.id,{name,prompt:"fixture "+name,trigger:"cron",schedule:"0 8 * * *",timezone:"UTC"});};
const wait=async(f:()=>boolean)=>{for(let i=0;i<500;i++){if(f())return;await new Promise(r=>setTimeout(r,20));}throw Error("timeout");};
const card=(botId:string)=>q.get<{id:string}>("SELECT id FROM approvals WHERE bot_id=? AND status='pending'",botId)?.id;
for(const scenario of ["allow","deny","allow_fail"] as const)test(`routine approval ${scenario} does not admit successor before decision`,async()=>{
 const decision=scenario==="deny"?"deny":"allow";const success=scenario==="allow";
 const a=create("A-"+scenario),b=create("B-"+scenario);
 setRoutineAutomation(owner.id,b.id,{mode:"notice",target:"Verified successor",afterRoutineId:a.id});
 assert.equal(fireRoutine(a),"fired");await wait(()=>!!card(a.botId)&&!isRunning(a.botId));
 const id=card(a.botId)!;const run=runs.list(a.id)[0];
 assert.equal(run.status,"running","waiting for approval is not terminal success");
 assert.match(run.note,/approval/i);assert.equal(runs.list(b.id).length,0);
 q.run("UPDATE routine_runs SET at=? WHERE id=?",Date.now()-14*86400000,run.id);assert.equal(runs.active(a.id),true,"persistent approval holds same run after 14 days");
 assert.equal(decideApproval(other.id,id,decision),false);assert.equal(runs.list(a.id)[0].status,"running");
 assert.equal(decideApproval(owner.id,id,decision),true);await wait(()=>!isRunning(a.botId)&&runs.list(a.id)[0].status!=="running");
 assert.equal(runs.list(a.id)[0].id,run.id);assert.equal(runs.list(a.id).length,1);
 assert.equal(runs.list(a.id)[0].status,success?"done":"error");assert.equal(pendingTry(a.id),null);
 await wait(()=>!!runs.list(b.id)[0]);assert.equal(runs.list(b.id)[0].status,success?"done":"skipped");
 assert.equal(decideApproval(owner.id,id,decision),true);assert.equal(runs.list(b.id).length,1);
});
after(()=>rmSync(process.env.DATA_DIR!,{recursive:true,force:true}));


for(const execute of [true,false])test(`CLI parked approval ${execute?"executes exactly once":"cannot report success without action receipt"}`,async()=>{
 const {setEngineHost,engineTurnOf}=await import("../src/agent/engine.js");
 const {waitForApproval}=await import("../src/agent/loop.js");
 const {parkedGrant,forgetCall}=await import("../src/agent/approval-wait.js");
 const {actionHash,noteOutcome}=await import("../src/agent/executions.js");
 const {approvals}=await import("../src/store.js");
 const fixture={type:"tool_use" as const,id:"cli-fixture",name:"fixture_local",input:{value:"public"}};
 const hash=actionHash(fixture.name,fixture.input);let effects=0;
 const bot=bots.create(owner.id,{name:"CLI A",hidden:true,model:"claude-code:sonnet"});
 const a=routines.create(bot.id,{name:"CLI A",prompt:"fixture",trigger:"cron",schedule:"0 8 * * *",timezone:"UTC"}),b=create("CLI B");
 setRoutineAutomation(owner.id,b.id,{mode:"notice",target:"Verified successor",afterRoutineId:a.id});
 let calls=0;
 setEngineHost({ensure:async()=>{},ready:async()=>{},awake:()=>true,kill:async()=>{},writeFile:async()=>{},hold:()=>()=>{},
 async exec(_bot,_args,_env,_cwd,_input,_signal,onLine){calls++;const emit=(e:unknown)=>onLine(JSON.stringify(e));
  const turn=engineTurnOf(bot.id);assert.ok(turn);let report:string;
  if(calls===1){const status=await waitForApproval(turn,fixture,{kind:"ask",policyKey:"fixture_local",title:"Allow fixture",reason:"Fixture",source:"Fixture",once:true});assert.equal(status,"parked");report="Waiting for your approval.";}
  else if(execute){const earlier=parkedGrant(bot.id,hash);assert.ok(earlier);assert.equal(approvals.consume(earlier,hash),true);forgetCall(earlier);effects++;noteOutcome(bot,earlier,"done");report="Fixture report after approval.";}else report="Fixture pretends it finished without executing.";
  emit({type:"result",is_error:false,result:report,usage:{}});return {code:0,stderr:""}; }});
 try{
  assert.equal(fireRoutine(a),"fired");await wait(()=>!!card(bot.id)&&!isRunning(bot.id));const apr=card(bot.id)!;
  const initial=runs.list(a.id)[0];assert.equal(initial.status,"running");assert.equal(runs.list(b.id).length,0);assert.equal(calls,1);
  assert.equal(q.get<{spend_key:string}>("SELECT spend_key FROM parked_approvals WHERE approval_id=?",apr)?.spend_key,"routine:"+initial.id);
  q.run("UPDATE routine_runs SET at=? WHERE id=?",Date.now()-14*86400000,initial.id);assert.equal(runs.active(a.id),true);
  assert.equal(decideApproval(owner.id,apr,"allow"),true);await wait(()=>!isRunning(bot.id)&&runs.list(a.id)[0].status!=="running");
  assert.equal(runs.list(a.id)[0].id,initial.id);assert.equal(runs.list(a.id)[0].status,execute?"done":"error");assert.equal(pendingTry(a.id),null);assert.equal(calls,2);assert.equal(effects,execute?1:0);
  await wait(()=>runs.list(b.id)[0]?.status===(execute?"done":"skipped"));assert.equal(runs.list(b.id).length,1);assert.equal(parkedGrant(bot.id,hash),null);
 }finally{setEngineHost(null);}
});
