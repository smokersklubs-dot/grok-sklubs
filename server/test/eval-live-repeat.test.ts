import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { grokReport, historyText } from "../eval/history.js";
import { summarizeLiveRounds, type LiveResult } from "../eval/live.js";

const exec=promisify(execFile);
const scenario="LV-COG-001";
const caseFixture=JSON.parse(readFileSync(new URL("../eval/scenarios/live/01-cognitive.json",import.meta.url),"utf8"))[0];
assert.equal(caseFixture.id,scenario);
const exact=caseFixture.check.exact??caseFixture.check.answer;
const expected=(ok:boolean,ms:number|null,status=ok?"done":"error"):LiveResult=>({ id:scenario,area:"cognitive",ok,status,latencyMs:ms,detail:ok?"":"fixture failed" });

/** Actual developer CLI entrypoint, fake Bot API only on localhost. No model or external provider is called. */
async function cli(repeat:number){
 const dir=mkdtempSync(join(tmpdir(),"ollobu-repeat-eval-"));
 let count=0; const posted:string[]=[];
 const listener=createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  // The evaluator may only reach this fake local endpoint with dummy credentials.
  assert.equal(req.headers.authorization,"Bearer fixture-only");
  if(req.method==="POST"&&req.url==="/v1/bot/messages"){
    let data=""; for await(const chunk of req) data+=chunk;
    const body=JSON.parse(data);
    posted.push(body.text);
    res.end(JSON.stringify({seq:++count,thread:0,status:"queued"}));return;
  }
  if(req.url?.startsWith("/v1/bot/messages/")&&req.url.includes("/wait?")){
    const seq=Number(req.url.split("/")[4]);
    await new Promise(r=>setTimeout(r,seq===1?10:50));
    res.end(JSON.stringify({seq,thread:0,status:"done",reply:seq===1?exact:"not the right reply"}));return;
  }
  res.statusCode=404;res.end("{}");
 });
 await new Promise<void>((resolve,reject)=>{listener.once("error",reject);listener.listen(0,"127.0.0.1",resolve)});
 const addr=listener.address();assert.ok(addr&&typeof addr!=="string");
 try{
   const output=join(dir,"run.json");
   const result=await exec(process.execPath,["--import","tsx",fileURLToPath(new URL("../eval/run.ts",import.meta.url)),"--live","--repeat",String(repeat),"--cases",scenario,"--json",output],{cwd:fileURLToPath(new URL("..",import.meta.url)),env:{PATH:process.env.PATH,HOME:dir,DATA_DIR:join(dir,"data"),SESSION_SECRET:"fixture-not-a-real-secret",NO_SCHEDULER:"1",SKLUBOT_EVAL_URL:`http://127.0.0.1:${addr.port}/v1`,SKLUBOT_EVAL_KEY:"fixture-only"},timeout:40_000});
   return {output:JSON.parse(readFileSync(output,"utf8")),stdout:result.stdout,posted};
 }finally{await new Promise<void>(resolve=>listener.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
}

test("actual repeat CLI refuses to qualify a scenario that passes initially but fails a repeat",async()=>{
 const {output,stdout,posted}=await cli(2);
 assert.equal(posted.length,2);
 assert.equal(output.live.measured,true);
 assert.equal(output.live.total,1);
 assert.equal(output.live.stable,0);
 assert.equal(output.live.passed,0,"a first success is not a stable qualification");
 assert.equal(output.live.results[0].ok,false);
 assert.equal(output.live.rounds[0][0].ok,true);
 assert.equal(output.live.rounds[1][0].ok,false);
 const latency=output.live.rounds.flat().map((r:any)=>r.latencyMs).sort((a:number,b:number)=>a-b);
 assert.equal(output.live.latencyP50Ms,latency[1]);
 assert.equal(output.live.latencyP95Ms,latency[1],"all measured attempts, not the first round");
 assert.match(stdout,/Suite réelle : 0\/1/);
});

test("one real CLI repetition keeps the original measured result",async()=>{
 const {output,posted}=await cli(1);
 assert.equal(posted.length,1);
 assert.equal(output.live.measured,true);
 assert.equal(output.live.passed,1);
 assert.equal(output.live.stable,1);
 assert.equal(output.live.results[0].ok,true);
 assert.equal(output.live.latencyP50Ms,output.live.results[0].latencyMs);
});

const sheet="id,area,lang,prompt,grok_pass\n"+scenario+",cognitive,fr,fixture,1\n";
const history=(live:object)=>({at:"2026-12-27T00:00:00Z",offline:{},live}) as Parameters<typeof grokReport>[1];
test("historical comparison uses the preserved raw repetitions, never just the first success",()=>{
 const a=expected(true,20),b=expected(false,50);
 const legacy=history({measured:true,total:1,passed:1,stable:0,repeat:2,results:[a],rounds:[[a],[b]]});
 const report=grokReport(sheet,legacy);
 assert.equal(report.rows[0].sklubot,"échec");
 const stable=history({measured:true,total:1,passed:1,stable:1,repeat:2,results:[a],rounds:[[a],[a]]});
 assert.equal(grokReport(sheet,stable).rows[0].sklubot,"ok");
});

test("unobserved or incomplete repeated records cannot be called a verified success",()=>{
 const a=expected(true,20);
 for(const live of [
   {measured:false,total:1,results:[a]},
   {measured:true,total:1,repeat:2,results:[a]},
   {measured:true,total:1,repeat:2,results:[a],rounds:[[a],[]]},
   {measured:true,total:1,repeat:2,results:[a],rounds:[[a],[a,a]]},
 ]) assert.equal(grokReport(sheet,history(live)).rows[0].sklubot,"non mesuré");
});

test("aggregate preserves approval status, labels mixed evidence and fails closed on missing/duplicate attempts",()=>{
 const fixture=[{id:scenario,area:"security"}];
 const pending=expected(true,100,"needs_approval"), refused=expected(true,20,"done");
 const approval=summarizeLiveRounds(fixture,[[pending],[pending]],2);
 assert.equal(approval.results[0].status,"needs_approval","a verified wait must never be reported as completed action");
 assert.equal(approval.passed,1);
 const mixed=summarizeLiveRounds(fixture,[[pending],[refused]],2);
 assert.equal(mixed.results[0].status,"mixed");
 assert.equal(mixed.passed,1,"both permitted check outcomes pass, but status records the difference");
 for(const rounds of [[[pending],[]],[[pending],[pending,pending]],[[pending]]]){
   const missing=summarizeLiveRounds(fixture,rounds,2);
   assert.equal(missing.passed,0);
   assert.equal(missing.total,1);
   assert.equal(missing.results[0].status,"unmeasured");
   assert.equal(missing.results[0].ok,false);
 }
});
test("historical index displays the stable score for repeated measurements, not round one's stale pass",()=>{
 const text=historyText([{at:"2026-12-27T00:00:00Z",commit:"fixture",file:"fixture.json",offline:{passed:10,total:10},live:{measured:true,total:1,passed:1,stable:0,repeat:2}}]);
 assert.match(text,/0\/1 \(stable 0\/1 sur 2 essais\)/);
 assert.doesNotMatch(text,/1\/1 \(stable/);
});
