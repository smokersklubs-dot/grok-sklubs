import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { projectHandoffCard } from "../../server/src/clientshared/projecthandoff.ts";
import { createDoc, serializeDoc } from "../src/lib/creative-graphics/document.ts";
import { resolveDesignHandoff,prepareDesignHandoff,safeDesignFallback } from "../src/lib/designProjectHandoff.ts";
const ref={studio:"design",ownerId:"owner",projectId:"saved",version:{kind:"revision",value:7}};
const makeDoc=(n)=>({...createDoc(),revision:n});
const saved={id:"saved",title:"Design",kind:"design",version:7,doc:makeDoc(7)};
const read=async()=>({design:saved});
test("exact owner/design/version only; stale, other owner, template and invalid doc fail",async()=>{
 assert.equal((await resolveDesignHandoff(ref,()=>"owner",read)).kind,"ready");
 assert.equal((await resolveDesignHandoff(ref,()=>"owner",async()=>({design:{...saved,version:8}}))).kind,"changed");
 assert.equal((await resolveDesignHandoff(ref,()=>"owner",async()=>({design:{...saved,id:"other"}}))).kind,"unavailable");
 assert.equal((await resolveDesignHandoff(ref,()=>"owner",async()=>({design:{...saved,kind:"template"}}))).kind,"unavailable");
 assert.equal((await resolveDesignHandoff(ref,()=>"owner",async()=>({design:{...saved,doc:{layers:[]}}}))).kind,"unavailable");
 let n=0;assert.equal((await resolveDesignHandoff(ref,()=>"other",async()=>{n++;return {design:saved}})).kind,"obsolete");assert.equal(n,0);
 let owner="owner",finish;const pending=resolveDesignHandoff(ref,()=>owner,()=>new Promise(r=>finish=r));
 owner="other";finish({design:saved});assert.equal((await pending).kind,"obsolete");
});
test("local fallback preserved unless empty or identical to a current saved design",async()=>{
 const base=serializeDoc(saved.doc),unknown=serializeDoc(makeDoc(9));
 assert.equal(safeDesignFallback(base,saved.doc),true);assert.equal(safeDesignFallback(unknown,saved.doc),false);
 assert.equal(safeDesignFallback("invalid",saved.doc),false);
 assert.equal((await prepareDesignHandoff(ref,()=>"owner",read,()=>unknown,async()=>null)).kind,"draft");
 const existing={design:{...saved,id:"another",doc:makeDoc(9)}};
 let reads=0;
 assert.equal((await prepareDesignHandoff(ref,()=>"owner",async()=>{reads++;return{design:saved}},()=>unknown,async()=>existing)).kind,"ready");
 assert.equal(reads,2);
 reads=0;
 assert.equal((await prepareDesignHandoff(ref,()=>"owner",async()=>({design:{...saved,version:++reads===1?7:8}}),()=>unknown,async()=>existing)).kind,"changed");
 let calls=0;
 assert.equal((await prepareDesignHandoff(ref,()=>"owner",read,()=>++calls===1?base:unknown,async()=>null)).kind,"draft");
});
test("navigation opens the existing modal exactly once, never replaces an active editor",async()=>{
 const source=globalThis.__designOpenSource??readFileSync(new URL("../src/lib/openDesignHandoff.ts",import.meta.url),"utf8");
 const fn=new Function("api","useStore","resolveDesignHandoff",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn openDesignHandoff;");
 const calls=[],opened=[];
 const s={user:{id:"owner"},view:"chat",modal:null,openModal:m=>{s.modal=m;opened.push(m)}};
 const open=fn(async(...a)=>{calls.push(a);return{design:saved}},{getState:()=>s},resolveDesignHandoff);
 assert.equal(await open(ref),"ready"); assert.deepEqual(opened,[{kind:"designStudio",handoff:ref}]);
 assert.deepEqual(calls,[["GET","/designs/saved",undefined,undefined,"owner"]]);
 assert.equal(await open(ref),"busy"); s.modal=null;s.view="design";assert.equal(await open(ref),"busy");assert.equal(opened.length,1);
});
test("server offers only a current owned and still-granted design revision",()=>{
 const source=globalThis.__designServerSource??readFileSync(new URL("../../server/src/design-handoff.ts",import.meta.url),"utf8");
 const fn=new Function("bots","rows","botReadDesign","projectHandoffCard",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn offerDesignHandoff;");
 const append=[];let version=7,generation=2,granted=true;
 const offer=fn({byId:()=>({id:"bot",userId:"owner",generation})},{append:(_b,body,thread)=>append.push({body,thread})},()=>{if(!granted)throw Error();return {...saved,version}},projectHandoffCard);
 const c={bot:{id:"bot",userId:"owner",generation:2},user:{id:"owner"},signal:new AbortController().signal,thread:4};
 assert.equal(offer(c,saved),true); assert.deepEqual(append,[{body:{kind:"card",card:{type:"project_handoff",project:ref}},thread:4}]);
 version=8;assert.equal(offer(c,saved),false);version=7;generation=3;assert.equal(offer(c,saved),false);
 generation=2;granted=false;assert.equal(offer(c,saved),false);assert.equal(append.length,1);
});
test("actual create/edit run offers only after the save; failed/stale save offers no card",async()=>{
 const source=globalThis.__designToolSource??readFileSync(new URL("../../server/src/agent/design-studio-bot-tools.ts",import.meta.url),"utf8");
 const src=source.slice(source.indexOf("const rate ="),source.length).replace("export const designStudioBotTools","const designStudioBotTools");
 const fn=new Function("RateWindow","bots","GraphicDocError","FONTS","getPage","pageCount","reviewGraphic","botCreateDesign","botEditDesign","getBrand","MAX_BOT_COMMANDS","offerDesignHandoff",stripTypeScriptTypes(src,{mode:"transform"})+"\nreturn designStudioBotTools");
 const offers=[];let fail=false;
 const mutate=()=>{if(fail)throw Error("conflict");return saved};
 const tools=fn(class{over(){return false}},{byId:()=>({id:"bot",userId:"owner",generation:2})},Error,[],()=>saved.doc,()=>1,()=>({}),mutate,mutate,()=>({}),30,(_c,d)=>offers.push(d.version));
 const c={bot:{id:"bot",userId:"owner",generation:2},user:{id:"owner"},signal:new AbortController().signal};
 for(const name of ["canvix_create","canvix_edit"]){
  const tool=tools.find(t=>t.spec.name===name);fail=true;assert.equal((await tool.run({},c)).isError,true);
  fail=false;assert.equal((await tool.run({},c)).isError,undefined);
 }
 assert.deepEqual(offers,[7,7]);
});

test("actual Design sync starts on the verified saved revision without opening newest or posting a copy",async()=>{
 const source=globalThis.__designSyncSource??readFileSync(new URL("../src/lib/creative-graphics/useDesignSync.ts",import.meta.url),"utf8");
 const fn=new Function("useCallback","useEffect","useRef","useState","ApiError","tr","createDoc",stripTypeScriptTypes(source.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"})+"\nreturn useDesignSync;");
 const effects=[],requests=[],loads=[];
 const useSync=fn(x=>x,f=>effects.push(f),x=>({current:x}),x=>[x,()=>{}],Error,x=>x,createDoc);
 const current=useSync(saved.doc,d=>loads.push(d),async(...args)=>{requests.push(args);return {designs:[{id:"most-recent",title:"Wrong project"}]}},undefined,saved);
 assert.equal(current.currentId,saved.id);assert.equal(current.version,7);assert.equal(current.status,"saved");
 const oldWindow=globalThis.window;globalThis.window={};const cleanup=effects.map(fn=>fn());
 await new Promise(r=>setImmediate(r));for(const c of cleanup)if(typeof c==="function")c();globalThis.window=oldWindow;
 assert.deepEqual(requests,[["GET","/designs"],["GET","/designs?kind=template"]]);assert.equal(loads.length,0);
});
