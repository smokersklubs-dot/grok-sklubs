import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const src = globalThis.__nativeWorkSource ?? readFileSync(new URL("../src/lib/nativeWork.ts", import.meta.url), "utf8");
const {workScope,sameWorkScope,nativeWorkReader,obsoleteWorkRead}=await import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(src)).toString("base64"));
function fixture(replies={}) {
 const calls=[];
 const client={get:async path=>{calls.push(path); if(!Object.hasOwn(replies,path))throw new Error("not found"); return await replies[path];}};
 let state={client,origin:"https://fixture.invalid",boot:"ready",user:{id:"owner"}};
 const scope=workScope(state),reader=nativeWorkReader(scope,()=>state);
 return {scope,reader,calls,change:patch=>{state={...state,...patch};},state:()=>state};
}
test("mobile uses canonical authorized mission and version endpoints",async()=>{
 const mission={id:"mission-a", ownerId:"shared-owner",state:"decision",pendingDecisions:1,creations:[{id:"creation-a",currentVersionId:"version-2"}]};
 const creation={id:"creation-a",versions:[{id:"version-2",n:2},{id:"version-1",n:1}]};
 const version={id:"version-1",creationId:"creation-a",n:1};
 const f=fixture({"/missions":{missions:[mission]},"/missions/mission-a":{mission}, "/creations/creation-a":{creation}, "/creations/creation-a/versions/version-1":{version}});
 assert.deepEqual(await f.reader.missions(),[mission]);assert.deepEqual(await f.reader.mission(mission.id),mission);assert.deepEqual(await f.reader.creation(creation.id),creation);assert.deepEqual(await f.reader.version(creation.id,version.id),version);
 assert.deepEqual(f.calls,["/missions","/missions/mission-a","/creations/creation-a","/creations/creation-a/versions/version-1"]);
 assert.ok(f.calls.every(p=>!p.includes("?")&&!p.includes("token")));
});
for(const method of ["missions","mission","creation","version"]){
 test(method+" rejects a late response from a previous scope",async()=>{
 let resolve; const pending=new Promise(r=>resolve=r);const f=fixture({"/missions":pending,"/missions/a":pending,"/creations/a":pending,"/creations/a/versions/b":pending});
 const p=f.reader[method]("a","b");f.change({user:{id:"new"}});resolve({missions:[],mission:{id:"a"},creation:{id:"a"},version:{id:"b",creationId:"a"}});
 await assert.rejects(p,obsoleteWorkRead);
 });
}
test("403/404 remains a normal error for the current account and no fallback request", async()=>{
 const f=fixture();await assert.rejects(f.reader.mission("unknown"),/not found/);assert.deepEqual(f.calls,["/missions/unknown"]);
});
test("stale 401 rejects as obsolete instead of a current screen error",async()=>{
 let reject; const pending=new Promise((_,r)=>reject=r);const f=fixture({"/missions":pending});const p=f.reader.missions();f.change({boot:"signedOut",user:null});reject(new Error("401"));await assert.rejects(p,obsoleteWorkRead);
});
test("before the request, an obsolete scope prevents any use of the old client",async()=>{
 const f=fixture();f.change({client:{get:async()=>({})}});await assert.rejects(f.reader.missions(),obsoleteWorkRead);assert.equal(f.calls.length,0);
});
test("a server response must contain the selected mission, creation and version IDs",async()=>{
 const f=fixture({"/missions/a":{mission:{id:"wrong"}},"/creations/a":{creation:{id:"wrong"}},"/creations/a/versions/b":{version:{id:"b",creationId:"wrong"}}});
 await assert.rejects(f.reader.mission("a"),/Unexpected/);await assert.rejects(f.reader.creation("a"),/Unexpected/);await assert.rejects(f.reader.version("a","b"),/Unexpected/);
});
test("identifier segments cannot escape their resource",async()=>{
 const f=fixture();for(const id of ["",".","..","a/b","a\\b"])await assert.rejects(f.reader.mission(id),/Invalid/);assert.equal(f.calls.length,0);
});
test("signed-out/offline unidentified sessions do not expose a scope",()=>{
 const f=fixture();assert.equal(sameWorkScope(f.scope,f.state()),true);f.change({user:null});assert.equal(workScope(f.state()),null);assert.equal(sameWorkScope(f.scope,f.state()),false);
});
