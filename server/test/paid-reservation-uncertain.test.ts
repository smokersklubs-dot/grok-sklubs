import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "ollobu-uncertain-spend-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
const { users, bots, settings } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { reserve, sweepUnknownSpend, unknownSpend, release, settle, thirdPartySummary } = await import("../src/thirdparty.js");
const owner = users.create("owner@example.test", "Owner", "unused");
const bot = bots.create(owner.id, {name:"Paid", hidden:true});
const request = {userId:owner.id,botId:bot.id,tool:"image",provider:"fake",maxUsd:0.2,idemKey:"same"};
const row = (id:string) => ({...q.get<{status:string;reserved_micros:number}>("SELECT status,reserved_micros FROM tool_spend WHERE id = ?", id)});

test("uncertain paid request from a timeout cannot overwrite its hold or emit a second admission", () => {
  const r = reserve(request); assert.equal(r.kind,"reserved"); if(r.kind!=="reserved") throw Error("reserve failed");
  assert.equal(unknownSpend(r.id, Error("connection lost"), true),true);
  assert.deepEqual(row(r.id), {status:"uncertain",reserved_micros:200000});
  const retry=reserve(request); assert.equal(retry.kind,"refused"); if(retry.kind!=="refused") throw Error("retry admitted");
  assert.match(retry.message,/may have been charged/i);
  assert.deepEqual(row(r.id), {status:"uncertain",reserved_micros:200000});
  // Neither a late clean failure nor a stale settlement may erase an unknown hold.
  release(r.id); settle(r.id,0,"late");
  assert.deepEqual(row(r.id), {status:"uncertain",reserved_micros:200000});
  settings.setBudget(owner.id,0.30);
  assert.equal(reserve({...request,idemKey:"new-job"}).kind,"refused");
  assert.equal(thirdPartySummary(owner.id).recent.find(r=>r.status==="uncertain")?.usd,.2);
});

test("restart sweep keeps uncertain reservations indefinitely and isolates owners", () => {
  settings.setBudget(owner.id,null);
  const r=reserve({...request,idemKey:"interrupted",maxUsd:.1}); assert.equal(r.kind,"reserved"); if(r.kind!=="reserved") throw Error("reserve failed");
  assert.equal(sweepUnknownSpend(),1);
  q.run("UPDATE tool_spend SET created_at=?, settled_at=? WHERE id=?",Date.now()-86400000,Date.now()-86400000,r.id);
  assert.equal(reserve({...request,idemKey:"interrupted",maxUsd:.1}).kind,"refused");
  assert.deepEqual(row(r.id),{status:"uncertain",reserved_micros:100000});
  const other=users.create("other@example.test","Other","unused");
  const otherBot=bots.create(other.id,{name:"Independent",hidden:true});
  const independent=reserve({...request,userId:other.id,botId:otherBot.id,idemKey:"interrupted",maxUsd:.1});
  assert.equal(independent.kind,"reserved"); if(independent.kind!=="reserved") throw Error("reserve failed");
  release(independent.id);
  const retried=reserve({...request,userId:other.id,botId:otherBot.id,idemKey:"interrupted",maxUsd:.1});
  assert.equal(retried.kind,"reserved"); if(retried.kind!=="reserved") throw Error("reserve failed");
  settle(retried.id,.05,"verified receipt");
  assert.deepEqual(reserve({...request,userId:other.id,botId:otherBot.id,idemKey:"interrupted",maxUsd:.1}),{kind:"replay",result:"verified receipt"});
});

test("paid connector chain stops after an ambiguous provider outcome instead of charging a fallback", async () => {
  const { runChain } = await import("../src/providers.js");
  settings.setBudget(owner.id,null);
  const called:string[]=[];
  const providers=[
    {id:"slow",label:"Slow",tier:"paid" as const,available:()=>true,estimateUsd:()=>.1,empty:()=>false,run:async()=>{called.push("slow");throw new Error("request timed out");}},
    {id:"fallback",label:"Fallback",tier:"paid" as const,available:()=>true,estimateUsd:()=>.2,empty:()=>false,run:async()=>{called.push("fallback");return {ok:true};}},
  ];
  const args={query:"public fixture"};
  const result=await runChain("test-paid-connector",providers,args,{bot},{allowPaid:true});
  assert.deepEqual(called,["slow"]);
  assert.equal(result.result,null);
  assert.match(result.refusal??"",/may have been charged/i);
  assert.equal(q.get<{status:string}>("SELECT status FROM tool_spend WHERE tool=?","test-paid-connector")?.status,"uncertain");
  const retry=await runChain("test-paid-connector",providers,args,{bot},{allowPaid:true});
  assert.equal(retry.result,null); assert.match(retry.refusal??"",/may have been charged/i); assert.deepEqual(called,["slow"]);
});
