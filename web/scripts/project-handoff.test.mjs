import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { projectHandoffCard, matchesHandoffRevision } from "../../server/src/clientshared/projecthandoff.ts";
import { createSocialHandoffInbox, resolveSocialHandoff } from "../src/lib/projectHandoff.ts";

const ref={studio:"social",ownerId:"owner",projectId:"sp_test",version:{kind:"revision",value:2}};
const post={id:"sp_test",revision:2,text:"existing draft",media:[]};
test("handoff card is a reference to exactly one existing project and version, not a document copy",()=>{
 const card=projectHandoffCard({...ref,token:"never",body:"never"});
 assert.deepEqual(card,{type:"project_handoff",project:ref});
 assert.equal(projectHandoffCard({...ref,projectId:"https://evil.invalid"}),null);
 assert.equal(projectHandoffCard({...ref,version:{kind:"revision",value:0}}),null);
 assert.equal(matchesHandoffRevision(ref,"owner",post),true);
 assert.equal(matchesHandoffRevision(ref,"other",post),false);
});
test("opening existing Social project verifies saved id, owner and exact revision via one read",async()=>{
 const reads=[];
 const result=await resolveSocialHandoff(ref,()=>"owner",async(id,owner)=>{reads.push([id,owner]);return {post};});
 assert.equal(result.kind,"ready");assert.equal(result.post,post);assert.deepEqual(reads,[["sp_test","owner"]]);
 const inbox=createSocialHandoffInbox();assert.equal(inbox.put(result,"owner"),true);
 assert.equal(inbox.consume(inbox.peek("owner"),"owner"),post);assert.equal(inbox.peek("owner"),null);
 assert.equal(inbox.consume(result,"owner"),null);
});
test("stale, deleted, wrong-id, unsupported, or other-account refs never open or recreate",async()=>{
 const stale=await resolveSocialHandoff(ref,()=>"owner",async()=>({post:{...post,revision:3}}));assert.equal(stale.kind,"changed");
 assert.equal((await resolveSocialHandoff(ref,()=>"owner",async()=>{throw Error("404")})).kind,"unavailable");
 assert.equal((await resolveSocialHandoff(ref,()=>"owner",async()=>({post:{...post,id:"other"}}))).kind,"unavailable");
 let reads=0;
 for(const [r,owner] of [[ref,"other"],[{...ref,studio:"video"},"owner"]]){
   const result=await resolveSocialHandoff(r,()=>owner,async()=>{reads++;return{post}});
   assert.notEqual(result.kind,"ready");
 }
 assert.equal(reads,0);
});
test("account change during loading or between verification and opening invalidates the handoff",async()=>{
 let owner="owner",finish;
 const pending=resolveSocialHandoff(ref,()=>owner,()=>new Promise(r=>finish=r));
 owner="other";finish({post});
 assert.equal((await pending).kind,"obsolete");
 const inbox=createSocialHandoffInbox();const checked={kind:"ready",project:ref,post};
 assert.equal(inbox.put(checked,"other"),false);assert.equal(inbox.put(checked,"owner"),true);
 assert.equal(inbox.peek("other"),null);assert.equal(inbox.peek("owner"),null);
});
function offerFixture({generation=2,actor="owner",fail=false}={}) {
 const source=globalThis.__handoffServerSource ?? readFileSync(new URL("../../server/src/social-handoff.ts",import.meta.url),"utf8");
 const appended=[];
 const fn=new Function("bots","rows","projectHandoffCard",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn offerSocialHandoff;");
 const offer=fn({byId:()=>({id:"bot",userId:"owner",generation})},{append:(bot,body,thread)=>{if(fail)throw Error("card save failed");appended.push({bot,body,thread});}},projectHandoffCard);
 const context={bot:{id:"bot",userId:"owner",generation:2},user:{id:actor},thread:7};
 return {offer:()=>offer(context,post),appended};
}
test("server offers saved project only on the current bot generation, owner and thread",()=>{
 const f=offerFixture();assert.equal(f.offer(),true);assert.equal(f.appended.length,1);assert.deepEqual(f.appended[0].body,{kind:"card",card:{type:"project_handoff",project:ref}});assert.equal(f.appended[0].thread,7);
 for(const args of [{generation:3},{actor:"other"},{fail:true}]){const bad=offerFixture(args);assert.equal(bad.offer(),false);assert.equal(bad.appended.length,0);}
});
test("actual social create tool creates once and offers the already saved project without publishing",async()=>{
 const source=globalThis.__handoffToolsSource ?? readFileSync(new URL("../../server/src/social-agent-tools.ts",import.meta.url),"utf8");
 const created=[],offered=[];
 const build=new Function("NETWORKS","createSocialDraft","social","socialStatus","SocialError","offerSocialHandoff","SOCIAL_ACCOUNT_STATUS","SOCIAL_STATUS_TOOL_SCHEMA","socialIdentities","socialRemoteNetworkAllowed","structuredResult",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn socialAgentTools;");
 const tools=build({},(owner,input,by)=>{created.push({owner,input,by});return{...post,status:"draft",title:"",deliveries:[]};},{accounts:{list:owner=>[{id:"sa_fixture",network:"sandbox",handle:"@a",displayName:"A",status:"connected",remoteVerified:false,owner}]}},{},Error,(ctx,p)=>{offered.push(p.id);return false;},"social_account_status",{type:"object"},rows=>rows,()=>true,(_adapter,value)=>({value}));
 const result=await tools.find(t=>t.spec.name==="social_draft_create").run({text:"existing draft"},{bot:{id:"bot",userId:"owner"},user:{id:"owner"}});
 assert.equal(JSON.parse(result.content).id,"sp_test");assert.equal(created.length,1);assert.deepEqual(offered,["sp_test"]);assert.equal(result.isError,undefined);
 const status=await tools.find(t=>t.spec.name==="social_account_status").run({account_id:"sa_fixture"},{bot:{id:"bot",userId:"owner"},user:{id:"owner"}});
 assert.equal(JSON.parse(status.content).id,"sa_fixture");assert.equal(JSON.parse(status.content).remoteVerified,false);assert.equal(created.length,1);assert.deepEqual(offered,["sp_test"]);
});
test("actual web handoff navigates only after the existing authorized GET and consumes once",async()=>{
 const source=globalThis.__handoffRuntimeSource ?? readFileSync(new URL("../src/lib/socialProjectHandoff.ts",import.meta.url),"utf8");
 const requests=[],views=[],listeners=[];
 let state={user:{id:"owner"},view:"chat",setView(view){views.push(view); const previous=state;state={...state,view};for(const fn of listeners)fn(state,previous);}};
 const store={getState:()=>state,subscribe:fn=>{listeners.push(fn);return()=>{}}};
 const build=new Function("api","useStore","createSocialHandoffInbox","resolveSocialHandoff",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn {openSocialHandoff,pendingSocialHandoff,consumeSocialHandoff};");
 const runtime=build(async (...args)=>{requests.push(args);return {post};},store,createSocialHandoffInbox,resolveSocialHandoff);
 assert.equal(await runtime.openSocialHandoff(ref),"ready");
 assert.deepEqual(requests,[["GET","/social/posts/sp_test",undefined,undefined,"owner"]]);assert.deepEqual(views,["social"]);
 const incoming=runtime.pendingSocialHandoff();assert.equal(runtime.consumeSocialHandoff(incoming),post);assert.equal(runtime.pendingSocialHandoff(),null);
});
