import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Fake wall clock, real new processes and DB, scripted model. No real 1-2 week uptime or provider claimed.
for(const days of [7,14])test(`routine resumes after ${days} simulated days, preserves checkpoint, posts nothing and runs at most once`,{timeout:120_000},()=>{
 const dir=mkdtempSync(path.join(tmpdir(),"ollobu-long-restart-"));
 const life=(mode:string)=>{
  const result=spawnSync(process.execPath,["--import","tsx",fileURLToPath(new URL("./fixtures/routine-fortnight-child.ts",import.meta.url)),mode,String(days)],{env:{PATH:process.env.PATH??"",HOME:dir,TMPDIR:dir,DATA_DIR:dir,DB_PATH:path.join(dir,"fixture.db"),SESSION_SECRET:"routine-restart-14-fixture-secret",NO_SCHEDULER:"1",DEFAULT_MODEL:"fortnight-fixture:fixture",COMPUTER:"browser",SHELL_ENABLED:"0",SKLUBOT_EVALUATION_ISOLATED:"1"},encoding:"utf8",timeout:45000});
  const line=result.stdout?.split("\n").find(x=>x.startsWith("RESULT "));assert.equal(result.status,0,result.stderr?.slice(-2500)||String(result.error));assert.ok(line,result.stderr?.slice(-2500));return JSON.parse(line.slice(7));
 };
 try{const first=life("setup");const next=life("resume");assert.equal(next.routineId,first.routineId);assert.equal(next.checkpoint,first.checkpoint);assert.equal(next.seen,1);assert.equal(next.latestStatus,"done");assert.equal(next.runIds.length,2);assert.equal(next.runIds[1],first.firstId);const last=life("again");assert.deepEqual(last.runIds,next.runIds);assert.equal(last.seen,0);assert.equal(last.skipRuns,1);}finally{rmSync(dir,{recursive:true,force:true});}
});
