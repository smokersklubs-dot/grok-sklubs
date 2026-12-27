import assert from "node:assert/strict";
import { test } from "node:test";
import { studioAgents, studioAgent, studioTarget, openStudioCorrectionDraft, studioCorrectionCopy } from "../src/lib/studioNavigation.ts";

const owned={id:"owned",kind:"agent"};
const chief={id:"chief",kind:"agent",primary:true};
const shared={id:"shared",kind:"agent",access:{role:"viewer"}};
const room={id:"room",kind:"room"};
const bots={owned,chief,shared,room};
test("studio roster excludes shared agents and rooms",()=>{
 assert.deepEqual(studioAgents(bots).map(b=>b.id),["owned","chief"]);
});
test("studio chooses explicit owned agent, selected owned agent, then primary",()=>{
 assert.equal(studioAgent(bots,"owned","chief"),owned);
 assert.equal(studioAgent(bots,"shared","owned"),owned);
 assert.equal(studioAgent(bots,"room","shared"),chief);
 assert.equal(studioAgent({shared,room},null,null),undefined);
});
test("action target is revalidated against account and current roster",()=>{
 assert.equal(studioTarget(bots,"owned","a","a"),owned);
 for(const id of ["shared","room","deleted","__proto__",null])assert.equal(studioTarget(bots,id,"a","a"),null);
 assert.equal(studioTarget(bots,"owned","a","b"),null);
 assert.equal(studioTarget(bots,"owned","a",null),null);
 assert.equal(studioTarget({owned:{...owned,access:{role:"member"}}},"owned","a","a"),null);
});

import { saveDraft, loadDraft } from "../src/lib/draftkeep.ts";


function fixture({draft="",uploads=[],kept=false,hook}={}){
 const bot={id:"owned",kind:"agent",generation:7},other={id:"other",kind:"agent",generation:4},shared={id:"shared",kind:"agent",generation:1,access:{role:"viewer"}};
 let state={user:{id:"a"},bots:{owned:bot,other,shared},selectedId:"other",view:"developer",drafts:{owned:draft,other:"other draft"},uploads:{owned:uploads},selectBot(id){state.selectedId=id;state.view="chat";hook?.(state);},setDraft(id,value){state.drafts[id]=value;writes.push([id,value]);},focusComposer(){focus++}};
 const writes=[];let focus=0;
 const run=(id="owned",account="a")=>openStudioCorrectionDraft(()=>state,account,id,"proof steps",(owner,id,generation)=>{assert.deepEqual([owner,id,generation],["a","owned",7]);return typeof kept==="function"?kept(owner,id,generation):kept;});
 return {state,run,writes,get focus(){return focus}};
}
test("a correction only fills a blank chat for the chosen agent, and a second click preserves it",()=>{const f=fixture();assert.equal(f.run(),"prepared");assert.equal(f.state.selectedId,"owned");assert.deepEqual(f.writes,[["owned","proof steps"]]);assert.equal(f.state.drafts.other,"other draft");assert.equal(f.focus,1);assert.equal(f.run(),"preserved");assert.equal(f.writes.length,1);});
for(const [name,opts] of [["in-memory text",{draft:"mine"}],["whitespace",{draft:" "}],["attachments",{uploads:[{}]}],["stored draft",{kept:true}]])test("preserves "+name,()=>{const f=fixture(opts);assert.equal(f.run(),"preserved");assert.equal(f.writes.length,0);assert.equal(f.state.selectedId,"owned");});
for(const [name,hook] of [["account change",s=>{s.user={id:"b"}}],["different agent",s=>{s.selectedId="other"}],["reset conversation",s=>{s.bots.owned={...s.bots.owned,generation:8}}],["revoked access",s=>{s.bots.owned={...s.bots.owned,access:{role:"viewer"}}}],["navigation refused",s=>{s.view="developer"}]])test("blocks "+name,()=>{const f=fixture({hook});assert.equal(f.run(),"blocked");assert.deepEqual(f.writes,[]);assert.equal(f.focus,0);});
test("shared, missing, or stale account cannot start",()=>{const f=fixture();for(const id of ["shared","missing","__proto__"])assert.equal(f.run(id),"blocked");assert.equal(f.run("owned","b"),"blocked");assert.deepEqual(f.writes,[]);assert.equal(f.state.view,"developer");});

test("real persisted draft loader protects the exact account, agent and generation including attachments",()=>{
 const values=new Map();
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),key:i=>[...values.keys()][i]??null,get length(){return values.size;}};
 saveDraft("a","owned",7,"",[{path:"uploads/fixture.txt",name:"fixture.txt",mime:"text/plain",size:5}],storage);
 const f=fixture({kept:(a,b,g)=>!!loadDraft(a,b,g,storage)});
 assert.equal(f.run(),"preserved");assert.equal(f.writes.length,0);
 assert.equal(loadDraft("b","owned",7,storage),null);
 assert.equal(loadDraft("a","other",7,storage),null);
 assert.equal(loadDraft("a","owned",8,storage),null);
});
test("correction text has a clear place for the problem and all ten supported languages",()=>{
 for(const locale of ["fr","en","zh","es","de","it","pt","ja","ar","hi"]){
  const copy=studioCorrectionCopy(locale);assert.ok(copy.label.length>2);assert.ok(copy.draft.includes("1.")&&copy.draft.includes("4."));assert.ok(copy.draft.includes("[")&&copy.draft.includes("]"));assert.ok(copy.preserved&&copy.blocked);
 }
 assert.match(studioCorrectionCopy("fr").draft,/test qui échoue/);assert.match(studioCorrectionCopy("fr").draft,/sans mon accord/);
 assert.equal(studioCorrectionCopy("unknown"),studioCorrectionCopy("en"));
});
