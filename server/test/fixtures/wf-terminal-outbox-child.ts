import {writeFileSync,readFileSync} from "node:fs";
import {join} from "node:path";
import type {WorkflowDraft} from "../../src/workflow-draft.js";
process.env.SESSION_SECRET="fixture-terminal-only-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.OPEN_SIGNUP="1";
process.env.EMAIL_VERIFICATION="0";process.env.DEFAULT_MODEL="demo:demo";
const mode=process.argv[2]!,scenario=process.argv[3]!;
const file=join(process.env.DATA_DIR!,"terminal-fixture.json");
const {routines,runs,onRunEnded}=await import("../../src/routines.js");
let meta:{owner:string;parent:string;child:string;trigger:string;nativeRun?:string}|undefined;
// Register before loading automations/routes: exit after runs.finish committed, before the automation listener.
onRunEnded((r,status,_note,runId)=>{
 if(mode==="boundary"&&meta?.parent===r.id&&status==="done"){
  writeFileSync(file,JSON.stringify({...meta,nativeRun:runId}));
  process.exit(77);
 }
});
const {api}=await import("../../src/routes.js");
const {q,db}=await import("../../src/db.js");
const {users,bots}=await import("../../src/store.js");
const {createWorkflowDraftStore}=await import("../../src/workflow-draft-store.js");
const automations=await import("../../src/automations.js");
const {dueRoutine,tickRoutines}=await import("../../src/scheduler.js");
const {onInternalEvent}=await import("../../src/internalevents.js");
const events:string[]=[];
onInternalEvent(e=>{if(e.type==="routine.run_ok"&&e.subjectId===meta?.parent)events.push(e.type);});
if(mode==="boundary"){
 const response=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json",origin:"http://localhost",host:"localhost"},
  body:JSON.stringify({email:"terminal-"+scenario+"@example.test",name:"R",password:"password-123",locale:"en"})});
 if(response.status!==200&&response.status!==201)throw Error("signup "+response.status+" "+await response.text());
 const owner=users.byEmail("terminal-"+scenario+"@example.test")!,bot=bots.primary(owner.id)!;
 const graph:WorkflowDraft={id:"terminal-"+scenario,ownerId:owner.id,version:1,status:"draft",
  nodes:[{id:"s",kind:"trigger",label:"Start",config:{input:{customer:1}}},{id:"r",kind:"report",label:"Report"}],
  edges:[{id:"e1",source:"s",target:"r"}]};
 createWorkflowDraftStore(db).create(owner.id,graph);
 const parent=routines.create(bot.id,{name:"Parent workflow",prompt:"",trigger:"cron",schedule:"0 * * * *",timezone:"UTC",paused:true});
 automations.setRoutineAutomation(owner.id,parent.id,{mode:"workflow",target:graph.id+"@1"});routines.update(parent.id,{enabled:true});
 const child=routines.create(bot.id,{name:"Child notice fixture",prompt:"",trigger:"cron",schedule:"59 23 31 12 *",timezone:"UTC",paused:true});
 automations.setRoutineAutomation(owner.id,child.id,{mode:"notice",target:"chain-fixture",afterRoutineId:parent.id,afterWhen:"ok"});routines.update(child.id,{enabled:true});
 const trigger=automations.triggers.create(owner.id,{event:"routine.run_ok",subject:parent.id,action:"notice",target:"trigger-fixture",botId:bot.id});
 meta={owner:owner.id,parent:parent.id,child:child.id,trigger:trigger.id};
 await dueRoutine(routines.byId(parent.id)!,Math.floor(Date.now()/3600000)*3600000);
 await new Promise(r=>setTimeout(r,500));
 throw Error("terminal crash boundary was not reached");
}else{
 meta=JSON.parse(readFileSync(file,"utf8"));
 if(mode==="edit"){
  routines.update(meta!.child,{enabled:false});
  automations.triggers.setEnabled(meta!.owner,meta!.trigger,false);
 }
 if(mode==="changed"){
  routines.update(meta!.child,{prompt:"changed after terminal commit"});
  q.run("UPDATE event_triggers SET target=? WHERE id=? AND user_id=?","changed-trigger",meta!.trigger,meta!.owner);
 }
 if(mode==="wrong-source")q.run("UPDATE routine_runs SET status='error' WHERE id=?",meta!.nativeRun!);
 if(mode==="claim"){
  // A real process terminates after the target admission CAS, before performing its action.
  const ledger=await import("../../src/routine-terminal-outbox.js");
  const e=ledger.claimTerminalDispatch();
  if(e?.kind!=="event")throw Error("observer row not first");
  ledger.finishTerminalDispatch(e,"admitted","fixture observer only");
  const d=ledger.claimTerminalDispatch();
  if(d?.kind!=="chain")throw Error("chain claim not selected");
  process.exit(78);
 }
 if(mode!=="inspect"){
  tickRoutines();
  if("dispatchTerminalEvents" in automations)await (automations as typeof import("../../src/automations.js")).dispatchTerminalEvents();
  await new Promise(r=>setTimeout(r,250));
  tickRoutines();
  await new Promise(r=>setTimeout(r,100));
 }
 const has=!!q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='routine_terminal_events'");
 const row=q.get<{status:string}>("SELECT status FROM routine_runs WHERE id=?",meta!.nativeRun!);
 const states=has?q.all("SELECT kind,state FROM routine_terminal_dispatches WHERE run_id=? ORDER BY kind",meta!.nativeRun!):[];
 const count=has?q.get<{n:number}>("SELECT COUNT(*) AS n FROM routine_terminal_events WHERE run_id=?",meta!.nativeRun!)?.n:0;
 const t=automations.triggers.list(meta!.owner).find(x=>x.id===meta!.trigger);
 console.log("RESULT "+JSON.stringify({status:row?.status,events:events.length,eventReceipts:count,states,childDone:runs.list(meta!.child).filter(x=>x.status==="done").length,triggerFired:t?.fired??-1}));
}
