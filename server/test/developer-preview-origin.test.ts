import assert from "node:assert/strict";
import { test } from "node:test";
import { isolatedPagesOrigin,pagesOrigin,pagesOriginProblem,pagesHostGuard } from "../src/pagesorigin.ts";
import { config } from "../src/config.js";
import { developerPreviewAvailability,verifiedPreviewReason,developerPreviewNotice } from "../src/clientshared/developerpreview.ts";
test("separating ports, schemes or DNS dots does not isolate a host-only session cookie",()=>{
 const app="https://app.example.test";
 for(const bad of ["https://app.example.test:8443","http://app.example.test","https://APP.example.test.","https://app.example.test./","https://:fake-secret@pages.example.test","https://user@pages.example.test","https://pages.example.test/path","https://pages.example.test/?a=1","https://pages.example.test/#bad","http://pages.example.test","ftp://pages.example.test","https://.","not a URL"]){
  assert.equal(isolatedPagesOrigin(bad,app),"",bad);
 }
 assert.equal(isolatedPagesOrigin("https://pages.example.test",app),"https://pages.example.test");
 assert.equal(isolatedPagesOrigin("http://127.0.0.1:8081","http://localhost:8787"),"http://127.0.0.1:8081");
 assert.equal(isolatedPagesOrigin("http://localhost:8081","http://localhost:8787"),"");
});
test("invalid configuration diagnostic does not echo credential or host data",()=>{
 const app=config.publicUrl,old=process.env.PAGES_ORIGIN;
 try{
  config.publicUrl="https://app.example.test";process.env.PAGES_ORIGIN="https://user:DO-NOT-LOG@private.example.test";
  assert.equal(pagesOrigin(),"");const msg=pagesOriginProblem();
  assert.ok(msg);assert.ok(!msg.includes("DO-NOT-LOG"));assert.ok(!msg.includes("private.example.test"));
 }finally{config.publicUrl=app;if(old===undefined)delete process.env.PAGES_ORIGIN;else process.env.PAGES_ORIGIN=old;}
});
test("separate static pages host serves only existing static routes, never app or live developer gateway",async()=>{
 const app=config.publicUrl,old=process.env.PAGES_ORIGIN;
 try{
  config.publicUrl="https://app.example.test";process.env.PAGES_ORIGIN="https://pages.example.test";
  for(const [path,allowed] of [["/p/private/s/fixture/",true],["/runtime/library.js",true],["/api/me",false],["/api/bots/b/developer",false],["/preview/live/job",false],["/",false]] as const){
   let passed=false;const result=await pagesHostGuard({req:{path,header:(n:string)=>n==="host"?"pages.example.test":undefined},text:(_s:string,status:number)=>status} as any,async()=>{passed=true;});
   assert.equal(passed,allowed,path);if(!allowed)assert.equal(result,404);
  }
 }finally{config.publicUrl=app;if(old===undefined)delete process.env.PAGES_ORIGIN;else process.env.PAGES_ORIGIN=old;}
});
test("developer preview remains unavailable under every origin configuration; unknown response cannot enable it",()=>{
 assert.deepEqual(developerPreviewAvailability(false),{on:false,off:"origin"});
 assert.deepEqual(developerPreviewAvailability(true),{on:false,off:"runtime"});
 for(const v of [undefined,null,{on:true,off:"origin"},{on:false,off:"other"}])assert.equal(verifiedPreviewReason(v),"unknown");
 assert.equal(verifiedPreviewReason({on:false,off:"runtime"}),"runtime");
 for(const locale of ["fr","en","es","de","it","pt","zh","ja","ar","hi"] as const){
  assert.ok(developerPreviewNotice(locale,"runtime").length>20);assert.ok(developerPreviewNotice(locale,"unknown").length>20);
 }
});
