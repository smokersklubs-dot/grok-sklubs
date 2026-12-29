import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { projectHandoffCard } from "../../server/src/clientshared/projecthandoff.ts";
import { matchesVideoProject,resolveVideoHandoff } from "../src/lib/projectHandoff.ts";
import { changeTab } from "../src/lib/artifactTabs.ts";
import { createVideoLeaveGuard,registerVideoActivity,activeVideoWork } from "../src/lib/videoLeaveGuard.ts";
const ref={studio:"video",ownerId:"owner",projectId:"video-token",version:{kind:"revision",value:7}};
const name="artifact-video-12345678-1234-1234-1234-123456789012";
const saved={token:"video-token",name,title:"Same montage",botId:"bot",artifact:true,versions:[{id:7},{id:6}],files:["studio.json"]};
test("read exact current video project revision, never copy or restore",async()=>{
 const reads=[];
 const result=await resolveVideoHandoff(ref,()=>"owner",async(id,owner)=>{reads.push([id,owner]);return saved});
 assert.equal(result.kind,"ready");assert.equal(result.saved,saved);assert.deepEqual(reads,[["video-token","owner"]]);
 assert.equal(matchesVideoProject(ref,"owner",saved),true);
 assert.equal(matchesVideoProject(ref,"owner",{...saved,versions:[{id:8},{id:7}]}),false);
 assert.equal(matchesVideoProject(ref,"other",saved),false);
});
test("stale revision, rotated token, generic artifact, wrong owner and delayed account switch fail closed",async()=>{
 assert.equal((await resolveVideoHandoff(ref,()=>"owner",async()=>({...saved,versions:[{id:8},{id:7}]}))).kind,"changed");
 assert.equal((await resolveVideoHandoff(ref,()=>"owner",async()=>({...saved,token:"rotated"}))).kind,"unavailable");
 assert.equal((await resolveVideoHandoff(ref,()=>"owner",async()=>({...saved,files:["index.html"]}))).kind,"unavailable");
 let reads=0;
 assert.equal((await resolveVideoHandoff(ref,()=>"other",async()=>{reads++;return saved})).kind,"obsolete");
 assert.equal(reads,0);
 let owner="owner",finish;
 const pending=resolveVideoHandoff(ref,()=>owner,()=>new Promise(r=>finish=r));
 owner="other";finish(saved);assert.equal((await pending).kind,"obsolete");
});
test("existing tab receives one pinned reference, not a duplicate document",()=>{
 const tab={token:saved.token,title:saved.title,botId:saved.botId};
 const v=changeTab([tab],tab,{...tab,handoff:ref},"bot");
 assert.equal(v.artifactTabs.length,1);assert.deepEqual(v.artifactTabs[0].handoff,ref);
 assert.deepEqual(v.artifact.handoff,ref);
});
const source=(globalThis.__videoHandoffSource??readFileSync(new URL("../src/lib/videoProjectHandoff.ts",import.meta.url),"utf8"));
function runtimeFixture({dirty=false,active=false,account="owner",revision=7}={}){
 const requests=[],opened=[];let retry;
 const s={user:{id:account},selectedId:"bot",bots:{bot:{id:"bot"}},showArtifact:tab=>opened.push(tab),selectBot:id=>{s.selectedId=id}};
 const fn=new Function("api","useStore","activeVideoWork","mayLeaveArtifact","resolveVideoHandoff",
 stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn openVideoHandoff");
 const open=fn(async(...a)=>{requests.push(a);return{...saved,versions:[{id:revision}]}},{getState:()=>s},()=>active,(_token,r)=>{retry=r;return !dirty},resolveVideoHandoff);
 return {requests,opened,open,s,retry:()=>retry?.()};
}
test("actual navigation only follows one account-bound GET and respects existing editor guard",async()=>{
 const f=runtimeFixture();assert.equal(await f.open(ref),"ready");
 assert.deepEqual(f.requests,[["GET","/pages/video-token/versions",undefined,undefined,"owner"]]);
 assert.deepEqual(f.opened,[{token:saved.token,title:saved.title,botId:saved.botId,handoff:ref,handoffRequest:1}]);
 const stale=runtimeFixture({revision:8});assert.equal(await stale.open(ref),"changed");assert.equal(stale.opened.length,0);
 const busy=runtimeFixture({active:true});assert.equal(await busy.open(ref),"busy");assert.equal(busy.opened.length,0);
 const dirty=runtimeFixture({dirty:true});assert.equal(await dirty.open(ref),"obsolete");assert.equal(dirty.opened.length,0);
});
test("server card names only saved private project on the live owner and generation",()=>{
 const src=globalThis.__videoHandoffServer??readFileSync(new URL("../../server/src/video-handoff.ts",import.meta.url),"utf8");
 const fn=new Function("bots","pages","rows","config","pageFiles","pageVersions","projectHandoffCard",stripTypeScriptTypes(src.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn offerVideoHandoff;");
 const appended=[];
 let visibility="private",generation=2;
 const offer=fn({byId:()=>({id:"bot",userId:"owner",generation})},{forPath:()=>({token:saved.token,userId:"owner",visibility})},
 {append:(_bot,body,thread)=>appended.push({body,thread})},{publicUrl:"https://example.test"},{get:()=>"{}"},{list:()=>[{id:7}]},projectHandoffCard);
 const ctx={bot:{id:"bot",generation:2},user:{id:"owner"},signal:new AbortController().signal,thread:4};
 assert.equal(offer(ctx,name),true);assert.deepEqual(appended,[{body:{kind:"card",card:{type:"project_handoff",project:ref}},thread:4}]);
 visibility="link";assert.equal(offer(ctx,name),false);visibility="private";generation=3;assert.equal(offer(ctx,name),false);assert.equal(appended.length,1);
});

test("actual video edit tool offers a card only after one successful save; stale and failed saves do not offer",async()=>{
 const src=globalThis.__videoEditSource??readFileSync(new URL("../../server/src/studiobottools.ts",import.meta.url),"utf8");
 const body=src.slice(src.indexOf("export const studioEditTool:"),src.indexOf("export const studioCatalogTool:")).replace("export const","const");
 const make=new Function("opSchema","load","applyOps","readLuts","randomUUID","OpError","storyFor","whyInvalid","saveProject","offerVideoHandoff","pageVersions",stripTypeScriptTypes(body,{mode:"transform"})+"\nreturn studioEditTool;");
 const savedCalls=[],offered=[];let fail=false;
 const tool=make({},()=>({name,head:7,story:{}}),()=>({story:{},done:["Edit"]}),x=>x,()=>"fixture",Error,(_id,s)=>s,()=>"invalid",(_name,_story,_ctx)=>{savedCalls.push(_name);return fail?{isError:true,content:"fail"}:{summary:"saved"}},(_ctx,n)=>offered.push(n),{list:()=>[{id:8}]});
 const c={bot:{id:"bot"}};
 assert.equal((await tool.run({name,version:6,operations:[]},c)).isError,true);assert.equal(savedCalls.length,0);
 fail=true;assert.equal((await tool.run({name,version:7,operations:[]},c)).isError,true);assert.equal(offered.length,0);
 fail=false;assert.equal((await tool.run({name,version:7,operations:[]},c)).isError,undefined);
 assert.deepEqual(savedCalls,[name,name]);assert.deepEqual(offered,[name]);
});

test("actual video leave guard does not discard newly changed work after a previous confirmation",()=>{
 let state={story:{frame:1},dirty:true,busy:false,recording:false};
 const guard=createVideoLeaveGuard(()=>state,()=>"confirm");
 assert.equal(guard.ask(),"confirm");guard.release();assert.equal(guard.ask(),null);
 assert.equal(guard.ask(),"confirm");guard.release();state={...state,story:{frame:2}};
 assert.equal(guard.ask(),"confirm");guard.release();state={...state,busy:true};assert.equal(guard.ask(),"confirm");
 state={...state,dirty:false,busy:false,recording:false};assert.equal(guard.ask(),null);
});
test("active recording or pending action blocks handoff and cleanup removes only its own registration",()=>{
 let state={story:{frame:1},dirty:true,busy:false,recording:true};
 const off=registerVideoActivity("token",()=>state);assert.equal(activeVideoWork("token"),true);assert.equal(activeVideoWork(),true);
 state={...state,recording:false,busy:true};assert.equal(activeVideoWork("token"),true);
 state={...state,busy:false};assert.equal(activeVideoWork("token"),false);
 const replacement=registerVideoActivity("token",()=>({...state,recording:true}));off();assert.equal(activeVideoWork("token"),true);
 replacement();assert.equal(activeVideoWork(),false);
});
test("confirmation cannot discard a timeline that changed while the question was open",()=>{
 let state={story:{frame:1},dirty:true,busy:false,recording:false};
 const guard=createVideoLeaveGuard(()=>state,()=>"confirm");
 assert.equal(guard.ask(),"confirm");
 state={...state,story:{frame:2}}; // edits arrived before the confirmation was answered
 guard.release();
 assert.equal(guard.ask(),"confirm");
 guard.release();
 assert.equal(guard.ask(),null);
});
