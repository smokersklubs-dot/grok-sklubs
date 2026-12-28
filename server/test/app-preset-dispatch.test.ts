import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-app-preset-"));
process.env.DB_PATH=":memory:";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.SESSION_SECRET="app-preset-fixture";process.env.HOSTED_MODE="0";
for(const k of ["OPENAI_API_KEY","ANTHROPIC_API_KEY","XAI_API_KEY","MODEL_API_KEY","FALLBACK_MODEL","FALLBACK_MODELS","AUX_MODEL"])process.env[k]="";
const {users,bots}=await import("../src/store.js");
const {q}=await import("../src/db.js");
const {newTurn,runReserved}=await import("../src/agent/loop.js");
const {authorize}=await import("../src/agent/authorize.js");
const {connectors}=await import("../src/connectors.js");
const {accounts}=await import("../src/native/accounts.js");
const {localTools}=await import("../src/localtools.js");
const user=users.create("app-preset@example.test","Owner","unused","en");
const acc=accounts.create(user.id,"gmail","fixture");
q.run("UPDATE native_accounts SET status='ready' WHERE id=?",acc.id);
const remote={spec:{name:"app_fixture__list",description:"List",inputSchema:{type:"object" as const,properties:{}}},connectorId:"fixture",connectorName:"Fixture",remoteName:"list",readOnly:true,destructive:false};
connectors.toolsFor=async()=>[remote];
localTools.toolsFor=()=>[{...remote,connectorId:"local",spec:{...remote.spec,name:"app_local__list"},command:true}];
let calls=0;
connectors.call=async(_id,_name,_input,_bot,_signal,beforeDispatch)=>{beforeDispatch?.();calls++;return {text:"fixture read",isError:false};};
const turnFor=(bot:ReturnType<typeof bots.create>)=>newTurn(bot,user,0,new AbortController().signal);
const call={type:"tool_use" as const,id:"case",name:remote.spec.name,input:{}};
test("lecture/discret and explicit apps-off omit native, remote and local MCP; standard/bureau preserve legitimate reads",async()=>{
 for(const preset of ["lecture","discret","standard","bureau"]){
  const b=bots.create(user.id,{name:preset,character:{permissionPreset:preset} as never});const t=await turnFor(b);
  const on=preset==="standard"||preset==="bureau";
  assert.equal(t.remote.has(remote.spec.name),on,preset+" remote");assert.equal(t.remote.has("app_local__list"),on,preset+" local");assert.equal([...t.remote.values()].some(r=>r.native?.accountId===acc.id),on,preset+" native");
 }
 const b=bots.create(user.id,{name:"explicit"});bots.patch(b.id,{disabledTools:["apps"]});assert.equal((await turnFor(bots.byId(b.id)!)).remote.size,0);
 const live=bots.create(user.id,{name:"allowed",autonomy:"trusted"}), t=await turnFor(live);assert.equal((await authorize(t,call)).kind,"allow");
 const out=await runReserved(t,call,undefined,"","",()=>{});assert.notEqual(out.isError,true);assert.match(JSON.stringify(out.content),/fixture read/);assert.equal(calls,1);
});
test("stale remote map cannot execute after effective permission changed, including pending adapter work",async()=>{
 const b=bots.create(user.id,{name:"revoked",autonomy:"trusted"}),t=await turnFor(b);const prior=calls;
 bots.patch(b.id,{character:{permissionPreset:"lecture"}});
 assert.equal((await authorize(t,call)).kind,"block");assert.equal((await runReserved(t,call,undefined,"","",()=>{})).isError,true);assert.equal(calls,prior);
 const native=[...t.remote].find(([,v])=>v.native?.risk==="read")!;assert.equal((await runReserved(t,{...call,id:"native-old",name:native[0]},undefined,"","",()=>{})).isError,true);
 const {runNativeTool}=await import("../src/native/tools.js");await assert.rejects(runNativeTool(acc.id,native[1].remoteName,{}, {botId:b.id}),/permission removed/);
 const fresh=bots.create(user.id,{name:"in-flight",autonomy:"trusted"}),f=await turnFor(fresh),original=connectors.call;
 try {connectors.call=async(_id,_name,_input,_bot,_signal,beforeDispatch)=>{bots.patch(fresh.id,{character:{permissionPreset:"discret"}});beforeDispatch?.();calls++;return {text:"never",isError:false};};
 assert.equal((await runReserved(f,call,undefined,"","",()=>{})).isError,true);assert.equal(calls,prior);
 } finally {connectors.call=original;}
});
