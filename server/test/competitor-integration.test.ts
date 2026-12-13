import { test } from "node:test";
import assert from "node:assert/strict";
import { replySubject, collapseRepeatedReplyPrefixes } from "../src/competitor/vendor/orca/reply-subject.js";
import { LocalVmLeasePool } from "../src/competitor/vendor/openmausbot/local-vm-lease.js";
import { JsonLineDecoder, type RpcMessage } from "../src/competitor/vendor/openbot/jsonl.js";
import { client, runJob, exitCode } from "../../scripts/sklubot-headless.mjs";
const valid = (x: unknown): x is RpcMessage => !!x && typeof x === "object" && "id" in x;
test("Orca reply chains normalize without duplicating prefixes",()=>{
  assert.equal(replySubject("Re: Re: mission"),"Re: mission");
  assert.equal(collapseRepeatedReplyPrefixes("mission"),"mission");
});
test("OpenMausBot local lease isolates targets and expires",()=>{
  const pool=new LocalVmLeasePool(100); const a=pool.forTarget("a"),b=pool.forTarget("b");
  assert.equal(a.claim("t1","b1",()=>true,0),true);
  assert.equal(a.claim("t2","b2",()=>true,1),false);
  assert.equal(b.claim("t2","b2",()=>true,1),true);
  a.release("t2"); assert.equal(a.current(()=>true,2)?.threadId,"t1");
  assert.equal(a.claim("t2","b2",()=>true,100),true);
});
test("OpenBot JSONL handles split UTF8 and final frames",()=>{
  const d=new JsonLineDecoder(valid), bytes=Buffer.from('{"id":"é"}\n{"id":2}');
  const i=bytes.indexOf(0xc3)+1;
  assert.deepEqual(d.push(bytes.subarray(0,i)),[]);
  assert.deepEqual(d.push(bytes.subarray(i)),[{id:"é"}]);
  assert.deepEqual(d.end(),[{id:2}]);
});
test("JSONL rejects oversized and malformed frames without echoing input",()=>{
  assert.throws(()=>new JsonLineDecoder(valid).push("x".repeat(1024*1024+1)),/limit/);
  assert.throws(()=>new JsonLineDecoder(valid).push("private-token\n"),/^Error: Invalid JSONL from provider$/);
  assert.throws(()=>new JsonLineDecoder(valid).push("{}\n"),/Invalid JSON-RPC/);
});
test("headless enforces origin, scope token, idempotency and no redirect",async()=>{
  assert.throws(()=>client("http://example.org","sk_bot_test"),/HTTPS/);
  assert.throws(()=>client("https://example.org","sk-team-test"),/scoped/);
  const api=client("https://example.org/api/v1","sk_bot_test",async (url,init)=>{
    assert.equal(String(url),"https://example.org/api/v1/bot/messages");
    assert.equal(init.redirect,"error");
    assert.equal(init.headers["idempotency-key"],"job-1");
    return Response.json({seq:7});
  });
  assert.throws(()=>api.send("mission",""),/idempotency/);
  assert.deepEqual(await api.send("mission","job-1"),{seq:7});
});
test("headless run stops at owner approval without auto-granting",async()=>{
  let sends=0, waits=0;
  const r=await runJob({send:async()=>{sends++;return {seq:5}},wait:async()=>{waits++;return {status:"needs_approval"}}},"mission","unique");
  assert.equal(sends,1);assert.equal(waits,1);assert.equal(r.status,"needs_approval");assert.equal(exitCode(r.status),3);
});
test("headless timeout preserves sequence and never resends",async()=>{
  let now=0,sends=0;
  const r=await runJob({send:async()=>{sends++;return {seq:8}},wait:async()=>({status:"working"})},"mission","key",{deadlineMs:1000,clock:()=>now,sleep:async(ms)=>{now+=ms}});
  assert.equal(sends,1);assert.deepEqual(r,{status:"timeout",seq:8});
});
