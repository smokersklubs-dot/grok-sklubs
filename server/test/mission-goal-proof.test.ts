import {test} from "node:test";
import assert from "node:assert/strict";
import {closeSync,mkdtempSync,unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import type {ToolContext} from "../src/agent/tools.js";

process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-mission-goal-proof-"));
process.env.SESSION_SECRET="fixture-secret-fixture-secret-fixture";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
for(const k of ["HOSTED_MODE","DATA_KEYS","DATA_KEY","MAX_BOTS","ALLOWED_EMAILS","SETUP_CODE"])delete process.env[k];
await import("../src/routes.js");
const {q}=await import("../src/db.js");
const {bots,users,rows}=await import("../src/store.js");
const {createGoal,goals,goalTools,goalAction}=await import("../src/agent/goals.js");
const {setCriteria,reviewOf}=await import("../src/agent/goalcriteria.js");
const {missionTools}=await import("../src/agent/missiontools.js");
const {missionRow}=await import("../src/missionroutes.js");
const {saveFile,openLibraryFile}=await import("../src/computer.js");
const user=users.create("mission-owner@example.invalid","Owner","fake","fr");
const goalUpdate=goalTools.find(t=>t.spec.name==="goal_update")!;
const missionCreate=missionTools.find(t=>t.spec.name==="mission_create")!;
const missionUpdate=missionTools.find(t=>t.spec.name==="mission_update")!;

async function fixture(label:string,promises?:string[]) {
  const bot=bots.create(user.id,{name:label});
  const thread=rows.append(bot,{kind:"message",role:"assistant",text:"Mission fixture"}).seq;
  const ctx:ToolContext={bot,user,thread,origin:"mission",depth:0,signal:new AbortController().signal};
  const created=await missionCreate.run({title:label,status:"running",...(promises?{promises}:{})},ctx);
  assert.equal(created.isError,undefined,String(created.content));
  const m=JSON.parse(String(created.content).split("\n")[1]);
  const g=createGoal(bot,{objective:label,thread,origin:"mission"});
  // Exact durable relations installed by launchMission; no fake external provider or scheduler.
  q.run("INSERT INTO work_links (object_kind,object_id,kind,ref,target_bot_id,target_generation,target_thread,created_at) VALUES ('mission',?,'conversation',?,?,?,?,?)",
    m.id,"mission-launch:"+bot.id,bot.id,bot.generation,thread,Date.now());
  q.run("INSERT INTO work_links (object_kind,object_id,kind,ref,created_at) VALUES ('mission',?,'execution',?,?)",m.id,"goal:"+g.id,Date.now());
  return {bot,ctx,m,g};
}
async function prove(f:Awaited<ReturnType<typeof fixture>>,ref="report.txt") {
  saveFile(f.bot.id,ref,"Verified local fixture");
  const promise=q.get<{id:number}>("SELECT id FROM mission_promises WHERE mission_id=? ORDER BY id LIMIT 1",f.m.id);
  const out=await missionUpdate.run({missionId:f.m.id,status:"done",link:{kind:"file",ref},...(promise?{keep:{promiseId:promise.id,kind:"file",ref}}:{})},f.ctx);
  assert.equal(out.isError,undefined,String(out.content));
  assert.equal(missionRow(f.m.id)?.status,"done");
}
function remove(f:Awaited<ReturnType<typeof fixture>>,ref="report.txt"){
  const file=openLibraryFile(f.bot.id,ref);closeSync(file.fd);unlinkSync(file.full);
}
const close=(ctx:ToolContext)=>goalUpdate.run({status:"complete",summary:"Report written",evidence:"report checked"},ctx);

test("mission goal cannot close from a fluent assertion while its mission has no verified result",async()=>{
  const f=await fixture("Unproven");
  const out=await close(f.ctx);
  assert.equal(out.isError,true,String(out.content));
  assert.equal(goals.byId(f.g.id)?.status,"active");
  assert.equal(missionRow(f.m.id)?.status,"running");
  assert.equal(reviewOf(f.g.id),null);
});
test("independent mission proof deleted before goal closure is refused, even after a previous done report",async()=>{
  const f=await fixture("Deleted result");
  await prove(f);remove(f);
  assert.equal((await close(f.ctx)).isError,true);
  assert.equal(goals.byId(f.g.id)?.status,"active");
});
test("verified mission report can close its goal without an additional round",async()=>{
  const f=await fixture("Verified result",["Report exists"]);
  await prove(f);
  assert.equal((await close(f.ctx)).isError,undefined);
  assert.equal(goals.byId(f.g.id)?.status,"complete");
});
test("owner acceptance rechecks the mission proof after a result was presented for review",async()=>{
  const f=await fixture("Review result",["Report exists"]);
  await prove(f);
  setCriteria(f.g.id,["A report","A title","A section"]);
  const out=await goalUpdate.run({status:"complete",summary:"Ready",criteria_evidence:["A stored report","The heading","The section label"]},f.ctx);
  assert.equal(out.isError,undefined,String(out.content));
  assert.equal(goals.byId(f.g.id)?.status,"blocked");
  assert.ok(reviewOf(f.g.id));
  remove(f);
  assert.throws(()=>goalAction(f.bot,f.g.id,"accept"),{status:409});
  assert.equal(goals.byId(f.g.id)?.status,"blocked");
  assert.ok(reviewOf(f.g.id));
});
test("generic conversational goals keep their current non-mission behavior",async()=>{
  const f=await fixture("Generic");
  const g=createGoal(f.bot,{objective:"A conversational answer",thread:f.ctx.thread!,origin:"user"});
  assert.equal((await close(f.ctx)).isError,undefined);
  assert.equal(goals.byId(g.id)?.status,"complete");
});

test("a surviving general result cannot substitute for a promise whose own proof disappeared",async()=>{
  const f=await fixture("Promise lost",["Specific report exists"]);
  await prove(f);
  saveFile(f.bot.id,"other.txt","Another actual result");
  assert.equal((await missionUpdate.run({missionId:f.m.id,link:{kind:"file",ref:"other.txt"}},f.ctx)).isError,undefined);
  remove(f);
  assert.equal((await close(f.ctx)).isError,true);
  assert.equal(goals.byId(f.g.id)?.status,"active");
});
test("a stopped or reassigned mission cannot be completed by its old goal",async()=>{
  for(const kind of ["stopped","reassigned"]){
    const f=await fixture("Former assignment "+kind);
    await prove(f);
    if(kind==="stopped")q.run("UPDATE missions SET status='stopped' WHERE id=?",f.m.id);
    else q.run("UPDATE missions SET bot_id=? WHERE id=?",bots.create(user.id,{name:"Replacement"}).id,f.m.id);
    assert.equal((await close(f.ctx)).isError,true);
    assert.notEqual(goals.byId(f.g.id)?.status,"complete");
  }
});
test("the verified result is read again by a new process from the same SQLite database and file library",async()=>{
  const f=await fixture("Restart proof");
  await prove(f);
  const routesUrl=new URL("../src/routes.ts",import.meta.url).href;
  const goalsUrl=new URL("../src/agent/goals.ts",import.meta.url).href;
  const proofUrl=new URL("../src/agent/mission-goal-proof.ts",import.meta.url).href;
  const code=`await import(${JSON.stringify(routesUrl)});const {goals}=await import(${JSON.stringify(goalsUrl)});const {missionGoalEvidenceCurrent}=await import(${JSON.stringify(proofUrl)});console.log("proof:"+missionGoalEvidenceCurrent(goals.byId(process.argv[1])));process.exit(0)`;
  const proof=()=>execFileSync(process.execPath,["--import","tsx","--input-type=module","-e",code,f.g.id],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:30000}).trim().split("\n").at(-1);
  assert.equal(proof(),"proof:true");
  remove(f);
  assert.equal(proof(),"proof:false");
});
