import type {WorkflowDraft} from "../../src/workflow-draft.js";
process.env.SESSION_SECRET="fixture-routine-wait-only-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.OPEN_SIGNUP="1";
process.env.EMAIL_VERIFICATION="0";process.env.DEFAULT_MODEL="demo:demo";
const {api}=await import("../../src/routes.js");
const {users,bots}=await import("../../src/store.js");
const {hashPassword}=await import("../../src/auth.js");
const {q,db}=await import("../../src/db.js");
const {createWorkflowDraftStore}=await import("../../src/workflow-draft-store.js");
const {routines,runs}=await import("../../src/routines.js");
const {setRoutineAutomation}=await import("../../src/automations.js");
const {dueRoutine,tickRoutines,fireRoutine}=await import("../../src/scheduler.js");
const {writeApprovals}=await import("../../src/workflow-write-approvals.js");
const {onInternalEvent}=await import("../../src/internalevents.js");
const {pendingTry}=await import("../../src/routinepacing.js");
const mode=process.argv[2]!,scenario=process.argv[3]!;
const out:Record<string,unknown>={};
let ownerId="",parentId="",childId="",approvalId="",nativeRunId="";
const events:{type:string;subjectId:string;userId:string}[]=[];
onInternalEvent(e=>{if(e.type==="routine.run_ok"||e.type==="routine.run_failed")events.push(e);});
const wait=async(pred:()=>boolean)=>{for(let i=0;i<200;i++){if(pred())return;await new Promise(r=>setTimeout(r,20));}throw Error("fixture timed out");};
if(mode==="setup"){
 const response=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json",origin:"http://localhost",host:"localhost"},
   body:JSON.stringify({email:"workflow-"+scenario+"@example.test",name:"R",password:"password-123",locale:"en"})});
 if(response.status!==200&&response.status!==201)throw Error("signup "+response.status+" "+await response.text());
 const owner=users.byEmail("workflow-"+scenario+"@example.test")!;
 const bot=bots.primary(owner.id)!;ownerId=owner.id;
 const graph:WorkflowDraft={id:"workflow-"+scenario,ownerId,version:1,status:"draft",
  nodes:[{id:"s",kind:"trigger",label:"Start",config:{input:{customer:1}}},{id:"g",kind:"approval",label:"Review"},{id:"r",kind:"report",label:"Report"}],
  edges:[{id:"e1",source:"s",target:"g"},{id:"e2",source:"g",target:"r"}]};
 createWorkflowDraftStore(db).create(ownerId,graph);
 const parent=routines.create(bot.id,{name:"Parent workflow",prompt:"",trigger:"cron",schedule:"0 * * * *",timezone:"UTC",paused:true});
 parentId=parent.id;setRoutineAutomation(ownerId,parent.id,{mode:"workflow",target:graph.id+"@1"});routines.update(parent.id,{enabled:true});
 const child=routines.create(bot.id,{name:"Child notice fixture",prompt:"",trigger:"cron",schedule:"59 23 31 12 *",timezone:"UTC",paused:true});
 childId=child.id;setRoutineAutomation(ownerId,child.id,{mode:"notice",target:"test-only",afterRoutineId:parent.id,afterWhen:"ok"});routines.update(child.id,{enabled:true});
 const slot=Math.floor(Date.now()/3600000)*3600000;
 out.slot=slot;
 out.fire=await dueRoutine(routines.byId(parent.id)!,slot);
 await wait(()=>writeApprovals.list(ownerId,"pending").length===1);
 approvalId=writeApprovals.list(ownerId,"pending")[0]!.id;
 nativeRunId=runs.list(parentId)[0]!.id;
 await new Promise(r=>setTimeout(r,150));
 // Long-lived waiting run must survive the 2-hour native threshold and skipped-history pruning.
 if(scenario==="approve"){
  q.run("UPDATE routine_runs SET at=? WHERE id=?",Date.now()-3*3600_000,nativeRunId);
  out.activeAfterWait=runs.active(parentId);
  for(let i=0;i<35;i++)runs.skipped(parentId,"fixture skipped while waiting");
  out.retained=!!q.get("SELECT 1 FROM routine_runs WHERE id=?",nativeRunId);
 }
}else{
 [ownerId,parentId,childId,approvalId,nativeRunId]=process.argv.slice(4,9);
 if(mode==="approve")await writeApprovals.decide(ownerId,approvalId,"approve");
 if(mode==="refuse")await writeApprovals.decide(ownerId,approvalId,"refuse");
 if(mode==="foreign"){
  const foreign=users.create("foreign-link-"+scenario+"@example.test","Other",hashPassword("password-234"),"en");
  q.run("INSERT INTO workflow_runs (id,owner_id,draft_id,revision,source,status,started_at,ended_at,routine_run_id) VALUES (?,?,?,1,'schedule','ok',?,?,?)",
    "foreign-"+scenario,foreign.id,"foreign-draft",Date.now(),Date.now(),nativeRunId);
 }
 if(mode==="expire")q.run("UPDATE workflow_write_approvals SET expires_at=? WHERE id=?",Date.now()-1,approvalId);
 tickRoutines();tickRoutines();
 await new Promise(r=>setTimeout(r,200));
 tickRoutines();
 await new Promise(r=>setTimeout(r,150));
}
out.owner=ownerId;out.parent=parentId;out.child=childId;out.approval=approvalId;out.nativeRun=nativeRunId;
out.parentStatus=q.get<{status:string}>("SELECT status FROM routine_runs WHERE id=?",nativeRunId)?.status??null;
out.parentNote=q.get<{note:string}>("SELECT note FROM routine_runs WHERE id=?",nativeRunId)?.note??null;
out.childDone=runs.list(childId).filter(x=>x.status==="done").length;
out.successEvents=events.filter(e=>e.subjectId===parentId&&e.userId===ownerId&&e.type==="routine.run_ok").length;
out.failureEvents=events.filter(e=>e.subjectId===parentId&&e.userId===ownerId&&e.type==="routine.run_failed").length;
out.retry=pendingTry(parentId);out.active=runs.active(parentId);
console.log("RESULT "+JSON.stringify(out));
