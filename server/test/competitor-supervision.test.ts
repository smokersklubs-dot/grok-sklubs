import { test } from "node:test";
import assert from "node:assert/strict";
import { currentAttempt } from "../src/competitor/supervision-guards.js";
import { isRpcFrame, rpcStream } from "../src/competitor/rpc-stream.js";

const c = { status: "running" };
const t = { state: "checking", goalId: "goal-a", attempts: 2 };
const a = { id: "attempt-a", result: "running" };
const e = { goalId: "goal-a", n: 2, attemptId: "attempt-a" };
test("only the current running attempt may commit a review", () => {
  assert.equal(currentAttempt(c,t,a,e), true);
  assert.equal(currentAttempt({status:"stopped"},t,a,e), false);
  assert.equal(currentAttempt(c,{...t,state:"stopped"},a,e), false);
});
test("stale reviewer cannot accept a newer or already completed attempt", () => {
  assert.equal(currentAttempt(c,{...t,attempts:3},a,e), false);
  assert.equal(currentAttempt(c,{...t,goalId:"goal-b"},a,e), false);
  assert.equal(currentAttempt(c,t,{...a,id:"attempt-b"},e), false);
  assert.equal(currentAttempt(c,t,{...a,result:"accepted"},e), false);
  assert.equal(currentAttempt(c,null,a,e), false);
});
test("ACP RPC framing handles split UTF8 and final frame", () => {
  const s=rpcStream();
  const frame={jsonrpc:"2.0",id:2,result:"é"};
  const data=Buffer.from(JSON.stringify(frame)+"\n"+JSON.stringify(frame));
  const split=data.indexOf(0xc3)+1;
  assert.deepEqual(s.push(data.subarray(0,split)),[]);
  assert.deepEqual(s.push(data.subarray(split)),[frame]);
  assert.deepEqual(s.end(),[frame]);
});
test("RPC stream accepts notifications and rejects conflicting or invalid replies", () => {
  assert.equal(isRpcFrame({jsonrpc:"2.0",method:"session/update",params:{}}),true);
  assert.equal(isRpcFrame({jsonrpc:"2.0",id:0,result:null}),true);
  assert.equal(isRpcFrame({jsonrpc:"2.0",id:0,result:null,error:{}}),false);
  assert.equal(isRpcFrame({jsonrpc:"1.0",id:0,result:null}),false);
  assert.equal(isRpcFrame([]),false);
});
test("RPC stream fails closed without leaking raw provider content", () => {
  const s=rpcStream();
  assert.throws(()=>s.push(Buffer.from("secret-provider-frame\n")),/^Error: Invalid provider RPC stream$/);
  assert.throws(()=>s.push(Buffer.from("{}\n")),/closed/);
  assert.throws(()=>rpcStream().push(Buffer.alloc(1024*1024+1, 120)),/Invalid provider RPC stream/);
});
