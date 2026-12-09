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

test("ACP rejects malformed error replies and ambiguous method frames", () => {
  for (const bad of [
    {jsonrpc:"2.0",id:2,error:null},
    {jsonrpc:"2.0",id:2,error:"failed"},
    {jsonrpc:"2.0",id:2,error:{code:-1.5,message:"failed"}},
    {jsonrpc:"2.0",id:2,error:{code:-1,message:42}},
    {jsonrpc:"2.0",id:2,error:{}},
    {jsonrpc:"2.0",id:2,method:1,result:"wrong"},
    {jsonrpc:"2.0",id:2,result:null,params:{}},
    {jsonrpc:"2.0",method:"session/update",params:null},
    {jsonrpc:"2.0",method:"session/update",params:"wrong"},
  ]) assert.equal(isRpcFrame(bad),false);
  assert.equal(isRpcFrame({jsonrpc:"2.0",id:2,error:{code:-32603,message:"failed",data:null}}),true);
  assert.equal(isRpcFrame({jsonrpc:"2.0",id:null,error:{code:-32700,message:"parse error"}}),true);
  assert.equal(isRpcFrame({jsonrpc:"2.0",id:2,method:"test",params:[]}),true);
  const s = rpcStream();
  assert.throws(()=>s.push(Buffer.from(JSON.stringify({jsonrpc:"2.0",id:2,error:"private"})+"\n")),/^Error: Invalid provider RPC stream$/);
  assert.throws(()=>s.push(Buffer.from('{"jsonrpc":"2.0","id":2,"result":null}\n')),/closed/);
});
