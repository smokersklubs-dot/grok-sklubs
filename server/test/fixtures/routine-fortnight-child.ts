// Real scheduler and persistent SQLite, real subprocess restart, explicitly fake wall clock and scripted model.
import assert from "node:assert/strict";
import type { TurnRequest, TurnResult } from "../../src/llm/types.js";
const [mode, rawDays] = process.argv.slice(2), days=Number(rawDays);
assert.ok([7,14].includes(days));assert.equal(process.env.SKLUBOT_EVALUATION_ISOLATED,"1");
const initial=Date.UTC(2027,0,10,9,0,0), now=initial+(mode==="setup"?0:days*86400000+3600000);
Date.now=()=>now; // deliberately no claim of elapsed real days; setTimeout/polling is still real.
const { users,bots,rows,botQueue }=await import("../../src/store.js");
const { api }=await import("../../src/routes.js");
const { createSession,SESSION_COOKIE }=await import("../../src/auth.js");
const { routines,runs }=await import("../../src/routines.js");
const { dueRoutine,catchUp }=await import("../../src/scheduler.js");
const { attachMission,missionRow,saveMissionCheckpoint }=await import("../../src/routine-missions.js");
const { registerProvider }=await import("../../src/llm/index.js");
const { setRoutineOptions }=await import("../../src/routineoptions.js");
const marker="FIXTURE-DURABLE-MISSION", checkpoint="association fixture: last verified stock 8; next compare same item; no changes";
const foreignCheckpoint="foreign-private-fixture-should-not-enter-owner-context", observed:string[]=[];
registerProvider({id:"fortnight-fixture",label:"Scripted test only",models:["fixture"],available:()=>true,async runTurn(req:TurnRequest):Promise<TurnResult>{
 const text=JSON.stringify(req.messages);if(text.includes(marker))observed.push(text);const answer="Rien de neuf.";req.onText?.(answer);return {content:[{type:"text",text:answer}],stopReason:"end",model:"fixture",usage:{inputTokens:1,outputTokens:1,cachedTokens:0}};
}});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(fn:()=>boolean,label:string){for(let i=0;i<200;i++){if(fn())return;await sleep(20)}throw Error("timed out: "+label)}
const byOwner=()=>users.byEmail("fortnight-a@example.invalid")!;
const byOther=()=>users.byEmail("fortnight-b@example.invalid")!;
function ownRoutine(){return routines.forBot(bots.list(byOwner().id).find(b=>b.name==="Watcher")!.id).find(r=>r.name==="Durable monitor")!;}
let routineId="",out:Record<string,unknown>={};
if(mode==="setup"){
 const a=users.create("fortnight-a@example.invalid","A","fixture","fr"),b=users.create("fortnight-b@example.invalid","B","fixture","fr");
 const ownerBot=bots.create(a.id,{name:"Watcher",model:"fortnight-fixture:fixture"}),otherBot=bots.create(b.id,{name:"Foreign",model:"fortnight-fixture:fixture"});
 const r=routines.create(ownerBot.id,{name:"Durable monitor",prompt:marker+" compare the same public fixture, alert only on a material change",trigger:"cron",schedule:"0 9 * * *",timezone:"UTC"});routineId=r.id;
 attachMission(r,ownerBot.generation,{mode:"continuous",endsAt:null});
 assert.equal(await dueRoutine(r,initial),"fired");await until(()=>runs.list(r.id).some(x=>x.status!=="running")&&!botQueue.unfinished().some(x=>x.bot_id===ownerBot.id),"first cycle");
 const first=runs.list(r.id)[0];assert.equal(first.status,"done");assert.ok(saveMissionCheckpoint(ownerBot.id,ownerBot.generation,first.id,checkpoint,now));
 const other=routines.create(otherBot.id,{name:"Foreign monitor",prompt:"FOREIGN",trigger:"cron",schedule:"0 9 * * *",timezone:"UTC"});attachMission(other,otherBot.generation,{mode:"continuous",endsAt:null});const foreignRun=runs.start(other.id);assert.ok(saveMissionCheckpoint(otherBot.id,otherBot.generation,foreignRun,foreignCheckpoint,now));runs.finish(foreignRun,"quiet","fixture");routines.pauseFor(other.id,"test paused");
 const skip=routines.create(ownerBot.id,{name:"Skip missed",prompt:"SKIP-FIXTURE",trigger:"cron",schedule:"0 9 * * *",timezone:"UTC"});setRoutineOptions(skip.id,{skipMissed:true});
 routines.create(ownerBot.id,{name:"Old weekly slot",prompt:"STALE-FIXTURE",trigger:"cron",schedule:"0 9 * * 1",timezone:"UTC"});
 out={routineId,firstId:first.id,checkpoint:missionRow(r.id)?.checkpoint,seen:observed.length};
}else if(mode==="resume"||mode==="again"){
 const r=ownRoutine();routineId=r.id;const bot=bots.byId(r.botId)!;const before=runs.list(r.id).length;const other=byOther();assert.equal(missionRow(r.id)?.checkpoint,checkpoint);
 const res=await api.request(`/routines/${r.id}/runs`,{headers:{cookie:`${SESSION_COOKIE}=${createSession(other.id).token}`}});assert.equal(res.status,404);
 const deny=await api.request(`/routines/${r.id}/run`,{method:"POST",headers:{cookie:`${SESSION_COOKIE}=${createSession(other.id).token}`,"content-type":"application/json"},body:"{}"});assert.equal(deny.status,404);
 catchUp();
 if(mode==="resume")await until(()=>runs.list(r.id).length===before+1&&runs.list(r.id)[0].status!=="running"&&!botQueue.unfinished().some(x=>x.bot_id===bot.id),"recent due after multi-day downtime");
 await sleep(250);
 const after=runs.list(r.id), skip=routines.forBot(bot.id).find(x=>x.name==="Skip missed")!;
 assert.equal(routines.byId(r.id)?.enabled,true);assert.equal(after.length,mode==="resume"?before+1:before);assert.equal(after[0].status,"done");assert.equal(missionRow(r.id)?.checkpoint,checkpoint);
 const main=rows.all(bot.id,bot.generation).filter(x=>!x.thread);assert.equal(main.filter(x=>x.body.kind==="message").length,0,"unchanged routine does not post in main chat");assert.ok(main.some(x=>x.body.kind==="event"&&x.body.event==="routine"&&x.body.quiet&&/rien de neuf/i.test(x.body.text)),"quiet report remains a hidden event");
 const stale=routines.forBot(bot.id).find(x=>x.name==="Old weekly slot")!;assert.equal(runs.list(stale.id).length,0,"a stale-only weekly slot is never replayed");
 const skipRuns=runs.list(skip.id);assert.equal(skipRuns.length,1);assert.equal(skipRuns[0].status,"skipped");
 if(mode==="resume"){assert.equal(observed.length,1);assert.ok(observed[0].includes(checkpoint));assert.ok(!observed[0].includes(foreignCheckpoint));}else assert.deepEqual(observed,[]);
 out={routineId,runIds:after.map(x=>x.id),checkpoint:missionRow(r.id)?.checkpoint,seen:observed.length,latestStatus:after[0].status,skipRuns:skipRuns.length,now};
}else throw Error("bad mode");
console.log("RESULT "+JSON.stringify(out));process.exit(0);
