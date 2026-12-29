import { activeDesignId, designIdFromAddress, designSearch, isDesignAddress } from "../src/lib/designRoute.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { NOTHING_OPEN, searchFor, viewFromSearch, workFromSearch } from "../src/lib/destinations.ts";
import { historicalForNative, nativeForHistorical, nativeSearchFor, routeWriteQueue } from "../src/lib/legacyDestinationBridge.ts";
import { nativeViewFromAddress } from "../src/lib/nativeDestinations.ts";
import { parseWorkPath } from "../../server/src/clientshared/workpaths.ts";
// Run the real route hook body with deterministic store/history adapters (not a browser or network).
const routeSource=stripTypeScriptTypes(readFileSync(new URL("../src/lib/useRoute.ts",import.meta.url),"utf8").replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"});


function fixture(initial,path="/"){
 const listeners=new Set(),workListeners=new Set(),events={},queued=[];
 let search=initial,pathname=path;const loc={get href(){return "https://fixture.test"+pathname+search},get search(){return search},get pathname(){return pathname},hash:""};
 const history=[],write=(kind,url)=>{const u=new URL(url,"https://fixture.test");search=u.search;pathname=u.pathname;history.push([kind,pathname+search]);};
 const window={location:loc,history:{pushState:(_s,_t,u)=>write("push",u),replaceState:(_s,_t,u)=>write("replace",u)},addEventListener:(k,fn)=>events[k]=fn,removeEventListener:(k)=>delete events[k]};
 let state={view:"home",selectedId:null,user:{id:"a"},bots:{},sentinel:false,setView(view){set({view});},selectBot(id){set({selectedId:id,view:"chat"});}};
 function set(p){const prev=state;state={...state,...p};for(const f of listeners)f(state,prev);}
 const store={getState:()=>state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)}};
 let work={...NOTHING_OPEN};
 function setWork(p){const prev=work;work={...work,...p};for(const f of workListeners)f(work,prev);}
 const workStore={getState:()=>work,setState:setWork,subscribe(fn){workListeners.add(fn);return()=>workListeners.delete(fn)}};
 const pathIntent=parseWorkPath(path);
 const openWorkPath=w=>{if(w.kind==="creation"){setWork({...NOTHING_OPEN,creation:w.creationId,version:w.versionId});set({view:"docs"});}else if(w.kind==="mission"){setWork({...NOTHING_OPEN,mission:w.missionId});set({view:"tasks"});}};
 let cleanup;
 const module=new Function("useEffect","useStore","useWorkRoute","INITIAL_WORK_PATH","openWorkPath","NOTHING_OPEN","searchFor","viewFromSearch","workFromSearch","historicalForNative","nativeForHistorical","nativeViewFromAddress","nativeSearchFor","routeWriteQueue","activeDesignId","designIdFromAddress","designSearch","isDesignAddress","window","queueMicrotask",routeSource+"\nreturn {useRouteSync}")(
 fn=>cleanup=fn(),store,workStore,pathIntent,openWorkPath,NOTHING_OPEN,searchFor,viewFromSearch,workFromSearch,historicalForNative,nativeForHistorical,nativeViewFromAddress,nativeSearchFor,(write)=>routeWriteQueue(write,fn=>queued.push(fn)),activeDesignId,designIdFromAddress,designSearch,isDesignAddress,window,fn=>queued.push(fn));
 module.useRouteSync();
 return {history,loc,set,setWork,get state(){return state},get work(){return work},flush(){while(queued.length)queued.shift()()},pop(url){const u=new URL(url,"https://fixture.test");search=u.search;pathname=u.pathname;events.popstate?.();},dispose(){cleanup?.();}};
}
function params(f){return Object.fromEntries(new URLSearchParams(f.loc.search))}
test("a mission link remains the same mission after canonical write and reload",()=>{const f=fixture("?view=missions&mission=mis_a&from=test");assert.deepEqual(params(f),{view:"missions",mission:"mis_a",from:"test"});assert.equal(f.state.view,"tasks");assert.equal(f.work.mission,"mis_a");const g=fixture(f.loc.search);assert.equal(g.work.mission,"mis_a");});
test("a creation link preserves the exact saved version across reload",()=>{const f=fixture("?view=creations&creation=doc_a&version=v_1");assert.deepEqual(params(f),{view:"creations",creation:"doc_a",version:"v_1"});assert.equal(f.state.view,"docs");const g=fixture(f.loc.search);assert.equal(g.work.creation,"doc_a");assert.equal(g.work.version,"v_1");});
for(const [query,target] of [["?view=tasks&mission=old_m",{view:"missions",mission:"old_m"}],["?view=documents&creation=old_c&version=old_v",{view:"creations",creation:"old_c",version:"old_v"}]])test("legacy detailed link "+query,()=>assert.deepEqual(params(fixture(query)),target));
test("resolver path opens the same detail, not a generic list",()=>{const f=fixture("","/creations/doc_a/versions/v_3");assert.equal(f.loc.pathname,"/");assert.deepEqual(params(f),{view:"creations",creation:"doc_a",version:"v_3"});});
test("one cross-destination link makes one history entry; Back restores exact version",()=>{
 const f=fixture("?view=creations&creation=doc_a&version=v_3");
 f.history.length=0;f.setWork({...NOTHING_OPEN,mission:"mis_b"});f.set({view:"tasks"});f.flush();
 assert.deepEqual(f.history,[["push","/?view=missions&mission=mis_b"]]);
 f.pop("/?view=creations&creation=doc_a&version=v_3");f.flush();
 assert.equal(f.state.view,"docs");assert.equal(f.work.creation,"doc_a");assert.equal(f.work.version,"v_3");assert.equal(f.history.length,1);
});
test("switching account clears a pending route and its previous detail",()=>{
 const f=fixture("?view=creations&creation=private_a&version=private_v");
 f.history.length=0;f.setWork({...NOTHING_OPEN,creation:"pending_a",version:"pending_v"});f.set({user:{id:"b"}});f.flush();
 assert.equal(f.work.creation,null);assert.equal(f.work.version,null);assert.deepEqual(params(f),{view:"creations"});
 assert.equal(f.history.some(x=>x[1].includes("pending_a")),false);
});
test("studio routes preserve unrelated query settings, not old mission data",()=>{
 const f=fixture("?view=missions&mission=mis_a&dev=gallery");f.set({view:"design"});f.flush();
 assert.deepEqual(params(f),{view:"design",dev:"gallery"});
});

test("unknown and inherited aliases are not routes",()=>{for(const key of ["__proto__","constructor","toString","hasOwnProperty","unknown"])assert.equal(viewFromSearch("?view="+key),null);});
test("legacy list-only links still open the native lists and canonical addresses",()=>{const f=fixture("?view=tasks");assert.equal(f.state.view,"tasks");assert.deepEqual(params(f),{view:"missions"});const g=fixture("?view=docs");assert.equal(g.state.view,"docs");assert.deepEqual(params(g),{view:"creations"});});
test("keeping one pending route write does not replay a disposed shell",()=>{
 const f=fixture("?view=missions&mission=old");f.history.length=0;f.setWork({...NOTHING_OPEN,mission:"later"});f.dispose();f.flush();assert.deepEqual(f.history,[]);
});

test("a legacy studio deep link preserves only the validated design and unrelated settings",()=>{
 const f=fixture("?studio=design&design=dsg_saved&mission=stale&dev=gallery");
 assert.equal(f.state.view,"design");
 assert.deepEqual(params(f),{view:"design",design:"dsg_saved",dev:"gallery"});
 const invalid=fixture("?view=design&design=../admin&dev=gallery");
 assert.deepEqual(params(invalid),{view:"design",dev:"gallery"});
});
