import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { test, after } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(process.cwd(), ".routine-chain-test-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER="browser";
const { q } = await import("../src/db.js");
const { users, bots } = await import("../src/store.js");
const { routines,runs } = await import("../src/routines.js");
const { setRoutineAutomation } = await import("../src/automations.js");
const { missingReportText }= await import("../src/agent/turn-request.js");
const { subscribe }=await import("../src/bus.js");
const { tr }=await import("../src/i18n.js");
const u=users.create("chain@example.test","Owner","unused","fr");
const create=(name:string, model?:string)=>{const bot=bots.create(u.id,{name,hidden:true,model});return routines.create(bot.id,{name,prompt:"fixture",trigger:"cron",schedule:"0 8 * * *",timezone:"UTC"});};
const chain=(r:string,source:string,afterWhen:"ok"|"any"="ok")=>setRoutineAutomation(u.id,r,{mode:"notice",target:"This action should not run unless admitted.",afterRoutineId:source,afterWhen});
after(()=>rmSync(process.env.DATA_DIR!,{recursive:true,force:true}));

test("missing upstream final report records blocked downstream history exactly once and no work starts", async()=>{
 const a=create("Agent A"),b=create("Agent B"),c=create("Agent C");
 chain(b.id,a.id);chain(c.id,b.id,"any");
 const notified:string[]=[];const off=subscribe(u.id,e=>{if(e.type==="routines")notified.push(e.botId);});
 const run=runs.start(a.id);const reason=tr("fr",missingReportText);
 try{
  runs.finish(run,"error",reason);
  assert.equal(runs.list(a.id)[0].status,"error");
  for(const r of [b,c]){
   const history=runs.list(r.id);assert.equal(history.length,1);
   assert.equal(history[0].status,"skipped");assert.match(history[0].note,/Agent A/);assert.ok(history[0].note.includes(reason));
   assert.equal(routines.byId(r.id)?.lastRunAt,null);assert.equal(q.get<{n:number}>("SELECT COUNT(*) n FROM bot_queue WHERE bot_id=?",r.botId)?.n,0);
   assert.equal(notified.filter(id=>id===r.botId).length,1);
  }
  runs.finish(run,"error",reason);
  assert.equal(runs.list(b.id).length,1);assert.equal(runs.list(c.id).length,1);
  assert.equal(notified.filter(id=>id===b.botId).length,1);
 } finally {off();}
});

test("success-only chains skip after owner stop, but explicit failure branch remains eligible on error",async()=>{
 const a=create("Stopped A"),b=create("B"),c=create("C");
 chain(b.id,a.id);chain(c.id,a.id,"any");
 runs.finish(runs.start(a.id),"error","stopped");
 assert.equal(runs.list(b.id)[0]?.status,"skipped");assert.equal(runs.list(c.id)[0]?.status,"skipped");
 // The explicit any branch is allowed on error; prove it doesn't receive a blocked receipt.
 const another=create("Failure A"),successOnly=create("Success B"),failureBranch=create("Error handler"); chain(successOnly.id,another.id);chain(failureBranch.id,another.id,"any");
 const other=users.create("foreign@example.test","Other","unused","en"), foreignBot=bots.create(other.id,{name:"foreign",hidden:true});
 const foreign=routines.create(foreignBot.id,{name:"foreign",prompt:"fixture",trigger:"cron",schedule:"0 8 * * *",timezone:"UTC"});
 // Simulate stale invalid relationship (the public API already rejects this).
 q.run("INSERT INTO routine_automation(routine_id,after_routine_id,updated_at) VALUES(?,?,?)",foreign.id,another.id,Date.now());
 runs.finish(runs.start(another.id),"error","A failed");
 assert.equal(runs.list(successOnly.id)[0]?.status,"skipped");assert.equal(runs.list(foreign.id).length,0);
 await until(()=>runs.list(failureBranch.id)[0]?.status==="done");assert.equal(runs.list(failureBranch.id).length,1);
});

async function until(probe:()=>boolean) {for(let i=0;i<500;i++){if(probe())return;await new Promise(r=>setTimeout(r,20));}throw Error("timeout waiting for routine history");}

test("real routine engine turn with tool step and no final report ends as error and blocks B and C",async()=>{
 const {setEngineHost}=await import("../src/agent/engine.js");
 const {fireRoutine}=await import("../src/scheduler.js");
 const {isRunning}=await import("../src/agent/loop.js");
 const a=create("Actual A","claude-code:sonnet"),b=create("Actual B"),c=create("Actual C");
 chain(b.id,a.id);chain(c.id,b.id);let calls=0;
 setEngineHost({ensure:async()=>{},ready:async()=>{},awake:()=>true,kill:async()=>{},writeFile:async()=>{},hold:()=>()=>{},
  async exec(_bot,_args,_env,_cwd,_input,_signal,onLine){calls++;const emit=(e:unknown)=>onLine(JSON.stringify(e));
   emit({type:"assistant",message:{content:[{type:"text",text:"Checking fixture."}]}});
   emit({type:"assistant",message:{content:[{type:"tool_use",id:"read-fixture",name:"Read",input:{}}]}});
   emit({type:"user",message:{content:[{type:"tool_result",tool_use_id:"read-fixture",content:"test data"}]}});
   emit({type:"result",is_error:false,result:"",usage:{}});return {code:0,stderr:""};
  }});
 try{
  assert.equal(fireRoutine(a),"fired");await until(()=>runs.list(a.id)[0]?.status==="error"&&!isRunning(a.botId));
  assert.equal(calls,1);assert.ok(runs.list(a.id)[0].note.includes(tr("fr",missingReportText)));
  for(const r of [b,c]){assert.equal(runs.list(r.id)[0]?.status,"skipped");assert.match(runs.list(r.id)[0].note,/Actual A/);assert.equal(routines.byId(r.id)?.lastRunAt,null);}
 }finally{setEngineHost(null);}
});


test("blocked receipts remain bounded without removing independent active history",()=>{
 const a=create("Repeated failed A"),b=create("Independent B");chain(b.id,a.id);
 const running=runs.start(b.id);
 for(let i=0;i<32;i++)runs.finish(runs.start(a.id),"error","Previous agent did not finish");
 assert.equal(q.get<{n:number}>("SELECT COUNT(*) n FROM routine_runs WHERE routine_id=? AND id GLOB 'run_chain_*'",b.id)?.n,30);
 assert.equal(q.get<{status:string}>("SELECT status FROM routine_runs WHERE id=?",running)?.status,"running");
 assert.equal(q.get<{n:number}>("SELECT COUNT(*) n FROM routine_run_ends WHERE run_id GLOB 'run_chain_*' AND run_id NOT IN (SELECT id FROM routine_runs)")?.n,0);
});
