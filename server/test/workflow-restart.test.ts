import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// P0.3: distinct processes, same isolated database. No provider, no network, no credentials.
const dir=mkdtempSync(path.join(tmpdir(),"sklubot-wf-restart-"));
function life(mode:string,slot:number,id=""){
 const p=spawnSync(process.execPath,["--import","tsx","test/fixtures/wf-restart-child.ts",mode,String(slot),id],{env:{...process.env,DATA_DIR:dir},encoding:"utf8",timeout:60000});
 const line=(p.stdout||"").split("\n").find(l=>l.startsWith("RESULT "));
 assert.ok(line,"child produced no result: "+p.stderr.slice(-500));
 return JSON.parse(line.slice(7)) as any;
}
const slot1=Math.floor(Date.now()/3600000)*3600000;
const slot2=slot1-3600000;
test("WF restart: a receipt survives a new process and the same slot is never run twice",()=>{
 const id=life("setup",slot1).id as string;
 const a=life("fire",slot1,id);
 assert.equal(a.result,"fired");assert.equal(a.done,1);
 const b=life("again",slot1,id); // process restarted after the receipt
 assert.equal(b.result,"claimed");assert.equal(b.done,1);assert.equal(b.running,0);
 assert.equal(b.enabled,true);
});
test("WF restart: a slot claimed before a crash is not replayed blindly and leaves no false success",()=>{
 const id=life("setup",slot2).id as string; // fresh process on the same database: creates a second routine
 const c=life("claim-only",slot2,id);
 assert.equal(c.claimed,true);assert.equal(c.done,0);
 const d=life("again",slot2,id); // restart: the claimed slot with no receipt stays unfired (no duplicate, no invented success)
 assert.equal(d.result,"claimed");assert.equal(d.done,0);assert.equal(d.running,0);
});
