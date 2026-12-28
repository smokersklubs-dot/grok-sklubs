import { Hono } from "hono";
import test from "node:test";
import assert from "node:assert/strict";
import { createComposioCatalog, registerComposioCatalog, composioCatalogConfig } from "../src/composiocatalog.js";
const KEY="ak_fixture_read_only_000",OTHER="ak_fixture_rotated_001",BASE="https://backend.composio.dev/api/v3.1/toolkits";
const toolkit=(slug:string,over:Record<string,unknown>={})=>({slug,name:"Mail fixture",type:"native",access:"all",toolkit_type:"api",is_local_toolkit:false,no_auth:false,auth_schemes:["oauth2"],composio_managed_auth_schemes:["oauth2"],meta:{description:"Public mail app",tools_count:12,triggers_count:5,version:"20250905_00",logo:"https://tracking.invalid/logo",app_url:"https://tracking.invalid/",categories:[{id:"productivity",name:"Productivity"}]},...over});
const page=(items:unknown[],next_cursor:string|null=null)=>Response.json({items,next_cursor,total_pages:10,current_page:1,total_items:100});
function fixture(fetcher:typeof fetch,config:()=>string|null=()=>KEY,clock=()=>1000){const app=new Hono<any>();app.use("*",async(c,next)=>{const u=c.req.header("x-test-user");if(u)c.set("user",{id:u,locale:"en",admin:u==="admin"});await next();});registerComposioCatalog(app,createComposioCatalog({fetcher,config,clock}));return (q="",u="member",method="GET")=>app.request("/connectors/composio/catalog"+(q?"?"+q:""),{method,headers:{...(u?{"x-test-user":u}:{}),"x-api-key":"attacker-provided",authorization:"private-session",cookie:"private-cookie"}});}

test("explicit project key config defaults disabled and cannot be set by even an admin via route",async()=>{
 assert.equal(composioCatalogConfig({COMPOSIO_API_KEY:KEY,OLLOBU_COMPOSIO_CATALOG_ENABLED:"1"}),null);
 assert.equal(composioCatalogConfig({OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY:KEY}),null);
 for(const value of ["ck_fixture_connect_000","uak_fixture_user_000","org_fixture_admin_000","ak_bad\nvalue"]){assert.equal(composioCatalogConfig({OLLOBU_COMPOSIO_CATALOG_ENABLED:"1",OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY:value}),null);}
 assert.equal(composioCatalogConfig({OLLOBU_COMPOSIO_CATALOG_ENABLED:"1",OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY:KEY}),KEY);
 let calls=0;const get=fixture(async()=>{calls++;return page([]);},()=>null);
 assert.equal((await get("","")).status,401);for(const user of ["admin","member"]){const r=await get("",user);assert.equal(r.status,200);const body=await r.json();assert.equal(body.enabled,false);assert.equal(body.connectionState,"not_connected_via_catalog");assert.deepEqual(body.results,[]);assert.doesNotMatch(JSON.stringify(body),/ak_|private/);}
 assert.equal((await get("key="+KEY,"admin","POST")).status,404);assert.equal(calls,0);
});

test("authenticated read-only catalogue projects native global metadata, never forwards caller creds or custom/private/local/connected data",async()=>{
 let calls=0;const get=fixture(async(input,init)=>{calls++;const u=new URL(String(input)),h=new Headers(init?.headers);assert.equal(u.origin+u.pathname,BASE);assert.equal(init?.method,"GET");assert.equal(init?.redirect,"error");assert.equal(init?.credentials,"omit");assert.equal(u.searchParams.get("type"),"native");assert.equal(u.searchParams.get("include_deprecated"),"false");assert.equal(u.searchParams.get("search"),"mail");assert.equal(u.searchParams.get("category"),"productivity");assert.equal(u.searchParams.has("user_id"),false);assert.equal(h.get("x-api-key"),KEY);assert.equal(h.has("authorization"),false);assert.equal(h.has("cookie"),false);
 return page([toolkit("mail",{connected_accounts:[{id:"SECRET_ACCOUNT",token:KEY}],auth_guide_url:"https://tracking.invalid/"}),toolkit("private",{type:"custom"}),toolkit("restricted",{access:"private"}),toolkit("local",{is_local_toolkit:true}),toolkit("retired",{deprecated:{toolkitId:"retired"}}),toolkit("echo",{name:KEY}),{slug:"bad",type:"native"}]);});
 assert.equal((await get("q=mail","" )).status,401);assert.equal(calls,0);
 const res=await get("q=mail&category=productivity");assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"private, no-store");const body=await res.json();assert.equal(body.enabled,true);assert.equal(body.source,"composio_native_catalog");assert.equal(body.results.length,1);assert.equal(body.results[0].slug,"mail");assert.equal(body.results[0].toolsCount,12);assert.equal(body.results[0].version,"20250905_00");assert.deepEqual(body.results[0].managedAuthSchemes,["oauth2"]);assert.equal(body.results[0].connectable,false);assert.equal(body.results[0].verification,"unverified");assert.doesNotMatch(JSON.stringify(body),/SECRET_ACCOUNT|tracking\.invalid|attacker-provided|private-session|ak_fixture/);assert.equal(calls,1);
 assert.equal((await get("q=mail&category=productivity","admin")).status,200);assert.equal(calls,1,"only projected public metadata shared in bounded cache");
});

test("pagination is bound to account/filter/limit, stale key rotation and explicit disable cannot serve old metadata",async()=>{
 let key:string|null=KEY,calls=0;const upstream="opaque:mail&user_id=admin";
 const get=fixture(async(input,init)=>{calls++;const u=new URL(String(input));assert.equal(u.origin+u.pathname,BASE);assert.equal(u.searchParams.has("user_id"),false);assert.equal(new Headers(init?.headers).get("x-api-key"),key);if(calls===2)assert.equal(u.searchParams.get("cursor"),upstream);return page([toolkit("mail")],calls===1?upstream:null);},()=>key);
 const first=await (await get("q=mail&limit=2")).json();const next="q=mail&limit=2&cursor="+encodeURIComponent(first.nextCursor);assert.notEqual(first.nextCursor,upstream);
 for(const [q,u] of [[next,"other"],[next.replace("q=mail","q=other"),"member"],[next.replace("limit=2","limit=1"),"member"],["q=mail&cursor="+encodeURIComponent(upstream),"member"]])assert.equal((await get(q,u)).status,400);
 assert.equal((await get(next)).status,200);assert.equal(calls,2);key=OTHER;assert.equal((await get(next)).status,400);assert.equal((await get("q=mail&limit=2")).status,200);assert.equal(calls,3);key=null;const disabled=await (await get("q=mail&limit=2")).json();assert.equal(disabled.enabled,false);assert.equal(calls,3);
});

test("strict fixed origin and key redaction on upstream rejection; rate and size caps",async()=>{
 let calls=0;const get=fixture(async()=>{calls++;return new Response(KEY,{status:302,headers:{location:"https://evil.invalid/"}});});
 for(const q of ["url=https%3A%2F%2Fevil.invalid","user_id=admin","q=mail&q=admin","limit=1000","q=https%3A%2F%2Fevil.invalid"]){assert.equal((await get(q)).status,400);}assert.equal(calls,0);
 const r=await get("q=mail");assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(await r.json()),/ak_fixture|evil\.invalid/);assert.equal(calls,1);
 const bad=fixture(async()=>new Response(new Uint8Array(2*1024*1024+1),{headers:{"content-type":"application/json"}}));assert.equal((await bad()).status,503);
 const limited=fixture(async()=>page([]));for(let i=0;i<8;i++)assert.equal((await limited()).status,200);assert.equal((await limited()).status,429);assert.equal((await limited("","other")).status,200);
});

test("configuration revoked in flight never returns or caches the old project response",async()=>{
 let key:string|null=KEY,resolve!: (r:Response)=>void,calls=0;
 let started!:()=>void;const start=new Promise<void>(r=>{started=r;});
 const catalog=createComposioCatalog({config:()=>key,fetcher:async()=>{calls++;if(calls===1){const wait=new Promise<Response>(r=>{resolve=r;});started();return wait;}return page([toolkit("fresh")]);}});
 const filter={q:"",category:"",limit:20},signal=new AbortController().signal;
 const old=catalog("a",filter,null,signal);await start;key=null;assert.equal((await catalog("b",filter,null,signal)).enabled,false);resolve(page([toolkit("old")]));await assert.rejects(old,/catalog_unavailable/);
 key=OTHER;const fresh=await catalog("a",filter,null,signal);assert.equal(fresh.results[0].slug,"fresh");assert.equal(calls,2);
});
