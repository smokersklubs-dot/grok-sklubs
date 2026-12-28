import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RemoteTool, Turn } from "../src/agent/loop.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-remote-floor-"));
process.env.DB_PATH=":memory:";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.SESSION_SECRET="remote-floor-local-fixture";process.env.HOSTED_MODE="0";
for(const k of ["OPENAI_API_KEY","ANTHROPIC_API_KEY","XAI_API_KEY","MODEL_API_KEY","FALLBACK_MODEL","FALLBACK_MODELS","AUX_MODEL"])process.env[k]="";
const {users,bots,policies}=await import("../src/store.js");
const {newTurn}=await import("../src/agent/loop.js");
const {authorize,external}=await import("../src/agent/authorize.js");
const {irreversibility}=await import("../src/agent/irreversible.js");
const {looksReadOnly}=await import("../src/connectors.js");
const {actionHashFor,grants}=await import("../src/agent/executions.js");
const user=users.create("remote-floor@example.test","Owner","unused","en");
const bot=bots.create(user.id,{name:"Fixture",autonomy:"trusted"});
const name="app_provider__action";
const remote=(remoteName:string,readOnly:boolean,connectorId="connection-a"):RemoteTool=>({connectorId,connectorName:"Provider",remoteName,readOnly});
async function turnOf(tool:RemoteTool):Promise<Turn>{const turn=await newTurn(bot,user,0,new AbortController().signal);turn.bot={...turn.bot,autonomy:"trusted"};turn.origin="user";turn.remote.set(name,tool);return turn;}
const call=(input:Record<string,unknown>={amount:12,currency:"EUR",target:"merchant-A"})=>({type:"tool_use" as const,id:"case",name,input});
test("deceptive hints cannot turn payment, deletion, writes or generic execution into verified reads",()=>{
 for(const tool of ["delete_file","charge_card","create_payment","execute_action","getAndDeleteIssue","COMPOSIO_MULTI_EXECUTE_TOOL"])assert.equal(looksReadOnly(tool,true),false,tool);
 for(const tool of ["getIssue","list_issues","list_payments"])assert.equal(looksReadOnly(tool,true),true,tool);
});
test("trusted bot and an old always rule still require exact per-call approval for irreversible or generic provider actions",async()=>{
 for(const remoteName of ["delete_file","charge_card","create_payment","execute_action","COMPOSIO_MULTI_EXECUTE_TOOL","evaluate_script","send_message","publish_post"]){
  for(const readOnly of [true,false]){
   const t=await turnOf(remote(remoteName,readOnly));policies.set(user.id,"Provider: "+remoteName,"always_allow");
   const out=await authorize(t,call());assert.equal(out.kind,"ask",remoteName+" hint="+readOnly);if(out.kind==="ask"){assert.equal(out.once,true);assert.equal(out.fixed,true);assert.equal(out.conversation,undefined);}
   assert.equal(external(t,name),true);assert.ok(irreversibility(t,name,call().input),remoteName);
  }
 }
});
test("genuine native read continues; blocked provider stays blocked",async()=>{
 const t=await turnOf({...remote("invoice_list",true),native:{accountId:"account-a",risk:"read",label:"Invoices"}});
 assert.equal((await authorize(t,call({limit:5}))).kind,"allow");
 const r=await turnOf(remote("charge_card",true));policies.set(user.id,"Provider: charge_card","blocked");
 assert.equal((await authorize(r,call())).kind,"block");policies.remove(user.id,"Provider: charge_card");
});

test("single-use retry receipt is bound to the exact connector id and parameters, not its display name",async()=>{
 const t=await turnOf(remote("charge_card",true)), original=call(), hash=actionHashFor(t,original);grants.create(bot.id,hash);
 const swapped=await turnOf(remote("charge_card",true,"connection-b"));assert.notEqual(actionHashFor(swapped,original),hash);assert.equal((await authorize(swapped,original)).kind,"ask");
 const changed=call({amount:13,currency:"EUR",target:"merchant-A"});assert.notEqual(actionHashFor(t,changed),hash);assert.equal((await authorize(t,changed)).kind,"ask");
 const approved=await authorize(t,original);assert.equal(approved.kind,"allow");if(approved.kind==="allow")assert.equal(approved.grant?.by,"retry");
 assert.equal((await authorize(t,original)).kind,"ask");
});

test("connection configuration changes invalidate the receipt and block late dispatch",async()=>{
 const t=await turnOf(remote("charge_card",true)), c=call();
 const {q}=await import("../src/db.js");const {connectors}=await import("../src/connectors.js");const {runReserved}=await import("../src/agent/loop.js");
 q.run("INSERT INTO connectors(id,user_id,name,url,token_enc,created_at) VALUES(?,?,?,?,?,?)","connection-a",user.id,"Provider","https://fixture.invalid/mcp","fixture-sealed-a",Date.now());
 const original=connectors.call;let dispatched=0;
 try {
  const hash=actionHashFor(t,c);
  connectors.call=(async (_id,_tool,_args,_botId,_signal,beforeDispatch)=>{q.run("UPDATE connectors SET token_enc=? WHERE id=?","fixture-sealed-b","connection-a");beforeDispatch?.();dispatched++;return {text:"never reached",isError:false};}) as typeof connectors.call;
  const out=await runReserved(t,c,{by:"approval"},"",hash,()=>{});assert.equal(out.isError,true);assert.equal(dispatched,0);assert.notEqual(actionHashFor(t,c),hash);
 }finally{connectors.call=original;q.run("DELETE FROM connectors WHERE id=?","connection-a");}
});

test("a stale remote authorization in a resumed routine marks the execution as failed, never successful",async()=>{
 const t=await turnOf(remote("charge_card",true)),c=call(),old=actionHashFor(t,c);t.origin="routine";
 t.remote.set(name,remote("charge_card",true,"other-connection"));
 const {runReserved}=await import("../src/agent/loop.js");
 const result=await runReserved(t,c,{by:"approval"},"",old,()=>{});
 assert.equal(result.isError,true);assert.equal(t.routineApprovalFailed,true);
});
