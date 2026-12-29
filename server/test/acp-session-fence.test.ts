import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
const dir=mkdtempSync(join(tmpdir(),"ollobu-acp-fence-"));
process.env.DATA_DIR=dir; process.env.SESSION_SECRET="fixture-secret-only-fixture-secret"; process.env.NO_SCHEDULER="1";
after(()=>rmSync(dir,{recursive:true,force:true}));
await import("../src/llm/index.js");
await import("../src/routes.js");
const { acpTurn, acpPermissionChoice }=await import("../src/agent/acpengine.js");
type Turn=Parameters<typeof acpTurn>[0]; type Transcript=Parameters<typeof acpTurn>[1]; type Launcher=NonNullable<Parameters<typeof acpTurn>[5]>;
const once={kind:"allow_once",optionId:"yes"}, always={kind:"allow_always",optionId:"always"}, reject={kind:"reject_once",optionId:"no"};
test("ACP permission is one-time only, never persistent by fallback",()=>{
 assert.equal(acpPermissionChoice({kind:"read"},[always]),null);
 assert.equal(acpPermissionChoice({kind:"read"},[always,once]),"yes");
 assert.equal(acpPermissionChoice({kind:"execute"},[always,reject]),"no");
 assert.equal(acpPermissionChoice({kind:"execute"},[always,{kind:"reject_always",optionId:"never"}]),null);
 assert.equal(acpPermissionChoice({kind:"read"},[once,{kind:"allow_always",optionId:"yes"}]),null);
 assert.equal(acpPermissionChoice({kind:"read"},[null,once] as any),null);
});
async function exercise(aborting=false, resume=false){
 const controller=new AbortController(); const texts:string[]=[], steps:string[]=[], thoughts:string[]=[], results:any[]=[], notices:string[]=[]; let ended=false,closed=false;
 const turn={bot:{id:"fixture-bot",model:"acp:opencode"},user:{locale:"en"},signal:controller.signal,origin:"chat",engineCaller:"fixture",outside:false} as unknown as Turn;
 const t={text:(s:string)=>texts.push(s),message:()=>{},stepStart:(id:string)=>steps.push(id),stepEnd:()=>{},notice:(s:string)=>notices.push(s),turnEnded:()=>{ended=true;},caption:{push:(s:string)=>thoughts.push(s)},failed:false,fatal:false,switched:false} as unknown as Transcript;
 const launch:Launcher=(_args,_env,onLine)=>{
  let doneResolve:(x:{code:number;stderr:string})=>void=()=>{}; const done=new Promise<{code:number;stderr:string}>(r=>doneResolve=r);
  const emit=(m:object)=>onLine(JSON.stringify(m));
  const reply=(id:number,result:object)=>emit({jsonrpc:"2.0",id,result});
  const ask=(id:number|string,sessionId:unknown,options= [once],kind="read")=>emit({jsonrpc:"2.0",id,method:"session/request_permission",params:{sessionId,toolCall:{kind},options}});
  const update=(sessionId:unknown,text:string)=>emit({jsonrpc:"2.0",method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text}}}});
  return {write(raw:string){const m=JSON.parse(raw);if(m.result?.outcome){results.push([m.id,m.result.outcome]);return;}
   if(m.method==="initialize") {ask(90,"own");update("own","before-binding");reply(m.id,{protocolVersion:1,agentCapabilities:{mcpCapabilities:{http:true},loadSession:resume}});}
   else if(m.method==="session/new"||m.method==="session/load") {ask(91,"own");update("own","before-prompt");reply(m.id,{sessionId:"own"});}
   else if(m.method==="session/prompt") {
    assert.equal(m.params.sessionId,"own");
    ask(92,"foreign");ask(93,undefined);ask(90,"own");ask(94,"own",[always]);
    update("foreign","foreign-secret"); update(undefined,"unbound-secret");
    emit({jsonrpc:"2.0",method:"session/update",params:{sessionId:"foreign",update:{sessionUpdate:"tool_call",toolCallId:"wrong",name:"wrong"}}});
    emit({jsonrpc:"2.0",method:"session/update",params:{sessionId:"foreign",update:{sessionUpdate:"agent_thought_chunk",content:{type:"text",text:"wrong-thought"}}}});
    ask(95,"own",[once,always]);ask(95,"own",[once]);ask(96,"own",[reject,always],"execute");ask("string-id","own");
    if(aborting){controller.abort();ask(98,"own");update("own","after-abort");} else update("own","valid");
    reply(m.id,{stopReason:"end_turn"});ask(97,"own");update("own","late-secret");
   }
  },close(){closed=true;doneResolve({code:0,stderr:""});},done};
 };
 await acpTurn(turn,t,"test","system","fixture-not-real-token",launch,{of:()=>resume?"own":null,save:()=>{},drop:()=>{}});
 return {texts,steps,thoughts,results,notices,ended,closed};
}
const cancelled={outcome:"cancelled"};
test("fresh ACP turn ignores foreign, unbound, replay and post-result messages; only current prompt grants once",async()=>{
 const r=await exercise();assert.deepEqual(r.texts,["valid"]);assert.deepEqual(r.steps,[]);assert.deepEqual(r.thoughts,[]);
 assert.deepEqual(r.results,[[90,cancelled],[91,cancelled],[92,cancelled],[93,cancelled],[90,cancelled],[94,cancelled],[95,{outcome:"selected",optionId:"yes"}],[95,cancelled],[96,{outcome:"selected",optionId:"no"}],["string-id",{outcome:"selected",optionId:"yes"}],[97,cancelled]]);
 assert.equal(r.ended,true);assert.equal(r.closed,true);assert.deepEqual(r.notices,[]);
});
test("resumed history is not streamed or authorized; abort revokes the active prompt",async()=>{
 const r=await exercise(true,true);assert.deepEqual(r.texts,[]);assert.deepEqual(r.steps,[]);assert.deepEqual(r.thoughts,[]);
 assert.deepEqual(r.results.slice(-2),[[98,cancelled],[97,cancelled]]);assert.equal(r.ended,false);assert.equal(r.closed,true);
});
