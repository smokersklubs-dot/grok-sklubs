import test from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { createMcpDiscovery, registerMcpDiscovery } from "../src/mcpdiscovery.js";

const registry = "https://registry.modelcontextprotocol.io/v0.1/servers";
const remote = (url:string,type="streamable-http")=>({url,type,headers:[{name:"Authorization",value:"not-for-output"}],variables:{}});
const item=(name:string,remotes:unknown[],status="active",isLatest=true)=>({server:{name,version:"1.2.3",title:"Test",description:"Public metadata",remotes,packages:[{identifier:"never-install"}],icons:[{src:"https://tracker.invalid/icon.svg"}],_meta:{publisher:"no"}},_meta:{"io.modelcontextprotocol.registry/official":{status,isLatest,updatedAt:"2026-12-28T00:00:00Z"}}});
const page=(servers:unknown[],nextCursor:string|null=null)=>Response.json({servers,metadata:{count:servers.length,nextCursor}});
function fixture(fetcher:typeof fetch,clock=()=>1000){
 const api=new Hono<any>();
 api.use("*",async(c,next)=>{const u=c.req.header("x-test-user");if(u)c.set("user",{id:u,locale:"en"});await next();});
 registerMcpDiscovery(api,createMcpDiscovery({fetcher,clock}));
 return async (query:string,user="a")=>api.request("/connectors/mcp/discover?"+query,{headers:{...(user?{"x-test-user":user}:{}),authorization:"secret-session",cookie:"private-session"}});
}

test("metadata only: fixed upstream, auth, filtering latest active, safe static HTTPS, no remote access or publisher instructions",async()=>{
 let calls=0;
 const get=fixture(async(input,init)=>{
  calls++;const u=new URL(String(input));assert.equal(u.origin+u.pathname,registry);assert.equal(u.searchParams.get("search"),"mail");assert.equal(u.searchParams.get("version"),"latest");assert.equal(u.searchParams.get("limit"),"20");assert.equal(init?.redirect,"error");const h=new Headers(init?.headers);assert.equal(h.has("authorization"),false);assert.equal(h.has("cookie"),false);
  return page([item("io.example/mail",[remote("https://api.example.com/mcp"),remote("http://api.example.com/mcp"),remote("https://127.0.0.1/mcp"),remote("https://user:pw@example.com/mcp"),remote("https://api.example.com/mcp?token=abc"),remote("https://{region}.example.com/mcp"),remote("https://localhost/mcp"),remote("https://api.example.com/mcp","stdio")]),item("io.example/mail-old",[remote("https://api.example.com/mcp")],"deprecated"),item("io.example/mail-stale",[remote("https://api.example.com/mcp")],"active",false),item("io.example/mail-package-only",[]),item("io.example/unrelated",[remote("https://api.example.com/mcp")])]);
 });
 assert.equal((await get("q=mail","")).status,401);assert.equal(calls,0);
 const res=await get("q=mail");assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"private, no-store");const body=await res.json();assert.equal(body.source,"official_mcp_registry");assert.equal(body.results.length,1);const found=body.results[0];assert.equal(found.name,"io.example/mail");assert.equal(found.version,"1.2.3");assert.equal(found.verification,"unverified");assert.equal(found.connectable,false);assert.deepEqual(found.remotes,[{type:"streamable-http",url:"https://api.example.com/mcp",requiresSetup:true}]);assert.doesNotMatch(JSON.stringify(body),/never-install|not-for-output|tracker\.invalid|private-session|pw@example|token=abc/);assert.equal(calls,1);
});

test("cursor scoped to account, exact query and limit; opaque upstream cursor encoded, bounded cache hit",async()=>{
 let calls=0,now=1000;const opaque="opaque:mail/1.2?x=1&search=evil";
 const get=fixture(async(input)=>{calls++;const u=new URL(String(input));assert.equal(u.origin+u.pathname,registry);assert.equal(u.searchParams.get("search"),"mail");assert.equal(u.searchParams.get("limit"),"2");if(calls===1)return page([item("io.example/mail-one",[remote("https://api.example.com/mcp")])],opaque);assert.equal(u.searchParams.get("cursor"),opaque);return page([item("io.example/mail-two",[remote("https://api.example.com/mcp")])]);},()=>now);
 const first=await (await get("q=mail&limit=2")).json();assert.ok(first.nextCursor);assert.notEqual(first.nextCursor,opaque);
 assert.equal((await get("q=mail&limit=2&cursor="+encodeURIComponent(opaque))).status,400);
 const next="q=mail&limit=2&cursor="+encodeURIComponent(first.nextCursor);
 assert.equal((await get(next,"b")).status,400);assert.equal((await get(next.replace("q=mail","q=other"))).status,400);assert.equal((await get(next.replace("limit=2","limit=1"))).status,400);assert.equal(calls,1);
 assert.equal((await get(next)).status,200);assert.equal(calls,2);assert.equal((await get(next)).status,200);assert.equal(calls,2);
 now+=600001;assert.equal((await get(next)).status,400);assert.equal(calls,2);
});

test("invalid search, oversized/malformed upstream, redirect and rate limit fail without following/faking results",async()=>{
 let calls=0;const get=fixture(async()=>{calls++;return new Response("x",{status:302,headers:{location:"http://169.254.169.254/"}});});
 for(const q of ["q=http%3A%2F%2F169.254.169.254","q=a","q=mail&limit=999","q=mail&q=evil","q=mail&url=https%3A%2F%2Fevil.invalid"]){assert.equal((await get(q)).status,400);}
 assert.equal(calls,0);assert.equal((await get("q=mail")).status,503);assert.equal(calls,1);
 const overflow=fixture(async()=>new Response(new Uint8Array(2*1024*1024+1),{headers:{"content-type":"application/json"}}));assert.equal((await overflow("q=mail")).status,503);
 const bad=fixture(async()=>Response.json({results:[]}));assert.equal((await bad("q=mail")).status,503);
 const throttled=fixture(async()=>page([]));for(let i=0;i<8;i++)assert.equal((await throttled("q=mail")).status,200);assert.equal((await throttled("q=mail")).status,429);assert.equal((await throttled("q=mail","b")).status,200);
});

test("stream abort discards partial response, and global rate cannot be bypassed by multiple accounts",async()=>{
 let cancelled=false,calls=0;
 let start!:()=>void;const started=new Promise<void>(r=>{start=r;});
 const controller=new AbortController();
 const discover=createMcpDiscovery({fetcher:async(_url,init)=>{
  calls++;assert.ok(init?.signal);if(calls>1)return page([]);
  return new Response(new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode('{"servers":['));start();},cancel(){cancelled=true;}}),{headers:{"content-type":"application/json"}});
 }});
 const pending=discover("a","mail",20,null,controller.signal);await started;await new Promise(r=>setImmediate(r));controller.abort();
 await assert.rejects(pending,/registry_unavailable/);assert.equal(cancelled,true);
 assert.equal((await discover("a","mail",20,null,new AbortController().signal)).results.length,0);assert.equal(calls,2,"incomplete response never cached");
 let globalCalls=0;const globalLimited=createMcpDiscovery({clock:()=>1000,fetcher:async()=>{globalCalls++;return page([]);}});
 for(let i=0;i<30;i++)await globalLimited("a"+i,"mail"+i,20,null,new AbortController().signal);
 await assert.rejects(globalLimited("other","mail-other",20,null,new AbortController().signal),/rate_limited/);assert.equal(globalCalls,30);
});
