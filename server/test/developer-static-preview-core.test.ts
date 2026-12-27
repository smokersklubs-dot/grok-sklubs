import assert from "node:assert/strict";
import { test } from "node:test";
import { createStaticPreviewGrants,parseStaticProjectRef,recordedHtml,staticPreviewHeaders } from "../src/developer-static-preview-core.ts";
const ref={kind:"creation",projectId:"saved",version:"rev-A"} as const;
const scope={...ref,ownerId:"owner",botId:"bot",generation:2,sessionHash:"hash",origin:"https://pages.example.test"};
test("one-use grant expires, is owner/session scoped, revoked or replaced; a restart drops pending grants",()=>{
 let at=1000,n=0;const gen=()=>String(++n).padStart(43,"a"),g=createStaticPreviewGrants(()=>at,gen);
 const a=g.issue(scope)!;assert.ok(a);assert.equal(g.revoke(a.ticket,"other","bot","hash"),false);assert.equal(g.revoke(a.ticket,"owner","bot","other-session"),false);
 assert.deepEqual(g.take(a.ticket,scope.origin),scope);assert.equal(g.take(a.ticket,scope.origin),null);
 const b=g.issue(scope)!;const c=g.issue(scope)!;assert.equal(g.take(b.ticket,scope.origin),null);
 assert.equal(g.revoke(c.ticket,"owner","bot","hash"),true);assert.equal(g.take(c.ticket,scope.origin),null);
 const d=g.issue(scope)!;at=d.expiresAt;assert.equal(g.take(d.ticket,scope.origin),null);
 const e=g.issue(scope)!;assert.equal(g.take(e.ticket,"https://other.example.test"),null);assert.equal(g.take(e.ticket,scope.origin),null);
 const f=g.issue(scope)!;assert.equal(createStaticPreviewGrants(()=>at,gen).take(f.ticket,scope.origin),null);
});
test("registry refuses arbitrary paths, URLs, extra arguments, malformed IDs and non-single-file snapshots",()=>{
 assert.deepEqual(parseStaticProjectRef(ref),ref);
 for(const x of [{...ref,url:"http://169.254.169.254/"},{...ref,projectId:"../x"},{...ref,version:"https://other.test"},{...ref,kind:"page",version:"0"},{...ref,kind:"page",version:"1e2"}])assert.equal(parseStaticProjectRef(x),null);
 const f={kind:"library",path:"projects/one.html",digest:"a".repeat(64),bytes:250};
 assert.deepEqual(recordedHtml(JSON.stringify([f])),{path:f.path,digest:f.digest});
 for(const bad of [[f,f],[{...f,path:"../x.html"}],[{...f,path:"/etc/x.html"}],[{...f,path:"C:/x.html"}],[{...f,path:".hidden.html"}],[{...f,digest:null}],[{...f,bytes:1000001}],[{...f,kind:"page"}]])assert.equal(recordedHtml(JSON.stringify(bad)),null);
});
test("passive snapshot policy forbids scripts and network, no app origin execution, cache or referral",()=>{
 const h=staticPreviewHeaders("https://app.example.test");
 assert.match(h["content-security-policy"],/^sandbox;/);
 for(const d of ["default-src","script-src","connect-src","frame-src","object-src","form-action","base-uri"])assert.ok(h["content-security-policy"].includes(d+" 'none'"));
 assert.ok(h["content-security-policy"].includes("frame-ancestors https://app.example.test"));
 assert.equal(h["referrer-policy"],"no-referrer");assert.equal(h["cache-control"],"private, no-store");assert.ok(!("set-cookie"in h));
});
