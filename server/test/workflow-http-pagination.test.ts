import assert from "node:assert/strict";
import { test, after } from "node:test";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "ollobu-pagination-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
const seen: URL[] = [];
const server = createServer((req, res) => {
  const u = new URL(req.url!, "http://localhost"); seen.push(u);
  const cursor = u.searchParams.get("page_cursor");
  res.setHeader("content-type", "application/json");
  if (u.pathname === "/redirect") { res.writeHead(302,{ location: "http://127.0.0.1:1" }); return res.end("{}"); }
  if (u.pathname === "/malformed") return res.end(JSON.stringify({ records: [] }));
  if (u.pathname === "/loop") return res.end(JSON.stringify({ records:[1], next:"same" }));
  if (u.pathname === "/large") return res.end(JSON.stringify({ records:Array(1001).fill(1), next:null }));
  if (u.pathname === "/down" && cursor) { res.statusCode = 503; return res.end("{}"); }
  res.end(JSON.stringify({ records:[cursor ? 2 : 1], next: cursor ? null : "https://evil.invalid/path?a=b" }));
});
const port = await new Promise<number>(r => server.listen(0,"127.0.0.1",()=> r((server.address() as {port:number}).port)));
after(() => new Promise<void>(r => server.close(()=>r())));
const base=`http://127.0.0.1:${port}`;
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { runWorkflow, checkRunnable } = await import("../src/workflow-runner.js");
const { resolveRequest, sendPaginatedRead, sendRequest } = await import("../src/workflow-http.js");
const { workflowCredentials } = await import("../src/workflow-credentials.js");
const owner=users.create("page@example.test","Page",hashPassword("page-password-1"),"fr");
const other=users.create("other@example.test","Other",hashPassword("other-password-1"),"fr");
const pagination={cursorParam:"page_cursor",nextCursorPath:"/next",itemsPath:"/records",maxPages:3};
import type { WorkflowDraft } from "../src/workflow-draft.js";
const graph=(route:string, options:Record<string,unknown>={}, config:Record<string,unknown>={}):WorkflowDraft=>({id:"pg",ownerId:owner.id,version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"Start"},{id:"read",kind:"action",label:"Read",config:{operation:{kind:"http",url:`${base}/${route}?filter=abc`,retries:0,pagination,...options},...config}},{id:"pick",kind:"action",label:"Items",config:{operation:{kind:"select",path:"/body/items"}}}],edges:[{id:"e1",source:"start",target:"read"},{id:"e2",source:"read",target:"pick"}]});
const run=(route:string,options:Record<string,unknown>={})=>runWorkflow(graph(route,options),owner.id,{source:"manual",revision:1});
test("real local guarded reads: opaque next token cannot redirect; aggregates for downstream",async()=>{
  const before=seen.length; const result=await run("records"); assert.equal(result.status,"ok",result.error);assert.deepEqual(JSON.parse(result.result!),[1,2]);
  assert.equal(result.steps[1]!.attempts?.length,2);const calls=seen.slice(before);assert.equal(calls.length,2);assert.equal(calls[1]!.pathname,"/records");assert.equal(calls[1]!.searchParams.get("filter"),"abc");assert.equal(calls[1]!.searchParams.get("page_cursor"),"https://evil.invalid/path?a=b");assert.ok(!JSON.stringify(result).includes("evil.invalid"));
});
test("loop, page cap, missing cursor, oversized page, 503 and redirect fail without a partial success",async()=>{
  for(const [route, opts, error] of [["loop",{},/boucle/],["records",{pagination:{...pagination,maxPages:1}},/limite/],["malformed",{},/incomplète/],["large",{},/1000/],["down",{},/page 2/],["redirect",{},/page 1/]] as const){const r=await run(route, opts);assert.equal(r.status,"error",route);assert.match(r.error,error);assert.equal(r.result,null);assert.equal(r.steps[2]!.status,"skipped");}
});
test("preflight rejects writes, each and continueOnFail; direct transport rejects pagination",async()=>{
  assert.throws(()=>checkRunnable(graph("records",{method:"POST"})),/GET/);
  assert.throws(()=>checkRunnable(graph("records",{}, {each:{max:1}})),/combinées/);
  assert.throws(()=>checkRunnable(graph("records",{continueOnFail:true})),/GET/);
  const req=resolveRequest({kind:"http",url:`${base}/records`,pagination},{});
  await assert.rejects(sendRequest(owner.id,req),/parcours de pagination/);
});
test("cancellation between pages and global call budget stop before dispatch",async()=>{
  const req=resolveRequest({kind:"http",url:`${base}/records`,pagination,retries:0},{}); const stop=new AbortController();let count=0;
  await assert.rejects(sendPaginatedRead(owner.id,req,()=>stop.abort(),()=>count++,stop.signal),/arrêt/);assert.equal(count,1);
  await assert.rejects(sendPaginatedRead(owner.id,req,()=>{},()=>{if(++count===3)throw Error("budget");}),/budget/);assert.equal(count,3);
});
test("credential owner and host cannot be bypassed by cursor; key query collision denied",async()=>{
  const req=resolveRequest({kind:"http",url:"https://api.example.test/v1",pagination,retries:0},{});
  let calls=0; const fetcher=async (_url:string|URL,init?:RequestInit)=>{calls++;assert.equal(new Headers(init?.headers).get("authorization"),"Bearer fake-secret-value");return new Response(JSON.stringify({records:[1],next:null}),{headers:{"content-type":"application/json"}});};
  // Use native credential creation contract; fixture token and host are fictional.
  const credential=workflowCredentials.create(owner.id,{name:"Fixture",host:"api.example.test",prefix:"Bearer",secret:"fake-secret-value"});
  const withCredential={...req,op:{...req.op,credentialId:credential.id}};
  await sendPaginatedRead(owner.id,withCredential,()=>{},()=>{},undefined,fetcher as any);assert.equal(calls,1);
  await assert.rejects(sendPaginatedRead(other.id,withCredential,()=>{},()=>{},undefined,fetcher as any),/disparu/);
  await assert.rejects(sendPaginatedRead(owner.id,{...withCredential,url:"https://evil.example.test/v1"},()=>{},()=>{},undefined,fetcher as any),/sert pour/);assert.equal(calls,1);
  const query=workflowCredentials.create(owner.id,{name:"Fixture query",host:"api.example.test",location:"query",header:"page_cursor",secret:"fake-query-secret"});
  await assert.rejects(sendPaginatedRead(owner.id,{...req,op:{...req.op,credentialId:query.id}},()=>{},()=>{},undefined,fetcher as any),/remplacer la clé/);assert.equal(calls,1);
});
