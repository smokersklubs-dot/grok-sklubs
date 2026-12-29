import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { createDoc, type GraphicDoc } from "../src/clientshared/graphicdoc.js";
import { createPortraitRunner, PortraitError, type PortraitRunner } from "../src/portrait-matting.js";
import { registerPortraitMattingRoutes } from "../src/portrait-matting-routes.js";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const source = "data:image/png;base64,YQ==";
type Owner = { id: string };
function fixture(runner: PortraitRunner, mutable?: { locked?: boolean; version?: number }) {
  const app = new Hono<{ Variables: { user: Owner } }>();
  app.use("*", async (c,next) => { const id = c.req.header("x-test-owner"); if (id) c.set("user",{id}); await next(); });
  const doc: GraphicDoc = { ...createDoc(), layers: [{id:"portrait",type:"image",name:"portrait",x:0,y:0,width:20,height:30,rotation:0,opacity:1,visible:true,locked:false,src:source}] };
  registerPortraitMattingRoutes(app,(owner,id) => {
    if (owner !== "owner" || id !== "design") throw Object.assign(new Error("not found"),{status:404});
    return {version:mutable?.version ?? 2,doc:{...doc,layers:[{...doc.layers[0],locked:mutable?.locked ?? false}]}};
  },runner);
  const req = (patch: Record<string,unknown> = {}, owner = "owner") => app.request("/designs/design/portrait-cutout",
    { method:"POST", headers:{"content-type":"application/json","x-test-owner":owner},
      body:JSON.stringify({ baseVersion:2,page:0,layerId:"portrait",sourceHash:sha(source),...patch })});
  return {app,req,doc};
}

const fakeOutput = Buffer.from("alpha");
test("authorization, exact source and saved version gate before worker; no mutation", async () => {
  let calls = 0;
  const f = fixture({configured:async()=>true,cutout:async (owner,input,max) => {
    assert.equal(owner,"owner"); assert.equal(input.toString(),"a"); assert(max > 0); calls++; return fakeOutput;
  }});
  assert.equal((await f.req({}, "other")).status,404);
  assert.equal((await f.req({}, "")).status,401);
  assert.equal((await f.req({baseVersion:1})).status,409);
  assert.equal((await f.req({sourceHash:"0".repeat(64)})).status,409);
  assert.equal((await f.req({page:9})).status,404);
  assert.equal((await f.req({layerId:"foreign"})).status,404);
  assert.equal((await f.req({layerId:"../no"})).status,400);
  assert.equal(calls,0);
  const response=await f.req();
  assert.equal(response.status,200); assert.equal(calls,1);
  const result=await response.json() as {src:string;sourceHash:string};
  assert.equal(result.src,"data:image/png;base64,"+fakeOutput.toString("base64"));
  assert.equal(result.sourceHash,sha(source));assert.equal(f.doc.layers[0].src,source);
});

test("inference completion rejects saved layer changed or locked; disabled and busy explicit",async()=>{
  const state={version:2,locked:false};
  const f=fixture({configured:async()=>true,cutout:async()=>{state.version=3;return fakeOutput;}},state);
  assert.equal((await f.req()).status,409);
  state.version=2;state.locked=true;
  assert.equal((await f.req()).status,409);
  for (const status of [429,503] as const) {
    const f=fixture({configured:async()=>false,cutout:async()=>{throw new PortraitError(status,"test");}});
    assert.equal((await f.req()).status,status);
  }
  assert.equal((await f.app.request("/designs/portrait-cutout/status",{headers:{"x-test-owner":"owner"}})).status,200);
});

test("bounded request rejects oversized JSON",async()=>{
  const f=fixture({configured:async()=>true,cutout:async()=>{throw new Error("must not run");}});
  assert.equal((await f.req({extra:"x".repeat(5000)})).status,413);
});

test("real worker disabled without explicit local settings",async()=>{
  const runner=createPortraitRunner({});
  assert.equal(await runner.configured(),false);
  await assert.rejects(runner.cutout("owner",Buffer.from("x"),100),{status:503});
});

const realEnabled = !!process.env.PORTRAIT_TEST_FIXTURE && !!process.env.OLLOBU_PORTRAIT_MODEL;
test("real local CPU worker: alpha PNG, no credentials inherited, no leaked scratch and concurrent busy",
  {skip:!realEnabled}, async()=>{
  const runner=createPortraitRunner();
  const bytes=await readFile(process.env.PORTRAIT_TEST_FIXTURE!);
  assert.equal(await runner.configured(),true);
  const prefix="ollobu-portrait-"+sha("real-test").slice(0,16)+"-";
  const before=(await readdir(tmpdir())).filter(x=>x.startsWith(prefix));
  const pending=runner.cutout("real-test",bytes,4_490_000);
  const concurrent=runner.cutout("real-test",bytes,4_490_000);
  const results=await Promise.allSettled([pending,concurrent]);
  const ok=results.find(r=>r.status==="fulfilled") as PromiseFulfilledResult<Buffer>;
  const busy=results.find(r=>r.status==="rejected") as PromiseRejectedResult;
  assert(ok);assert.equal(busy.reason.status,429);
  assert.equal(ok.value.readUInt32BE(16),512); assert.equal(ok.value.readUInt32BE(20),512);
  assert.equal(ok.value[25],6); // color type RGBA.
  assert.deepEqual((await readdir(tmpdir())).filter(x=>x.startsWith(prefix)),before);
  await assert.rejects(runner.cutout("real-test",bytes,10),{status:413});
  assert.deepEqual((await readdir(tmpdir())).filter(x=>x.startsWith(prefix)),before);
});

test("real Hono preview route returns RGBA without modifying saved owner layer",
  {skip:!realEnabled}, async()=>{
  const bytes=await readFile(process.env.PORTRAIT_TEST_FIXTURE!);
  const src="data:image/png;base64,"+bytes.toString("base64");
  const doc: GraphicDoc={...createDoc(),layers:[{id:"portrait",type:"image",name:"portrait",x:0,y:0,
    width:20,height:30,rotation:0,opacity:1,visible:true,locked:false,src}]};
  const original=JSON.stringify(doc);
  const app=new Hono<{Variables:{user:Owner}}>();
  app.use("*",async(c,next)=>{c.set("user",{id:"real-owner"});await next();});
  registerPortraitMattingRoutes(app,(owner,id)=>{
    assert.equal(owner,"real-owner");assert.equal(id,"saved");return {version:2,doc};
  },createPortraitRunner());
  const r=await app.request("/designs/saved/portrait-cutout",{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({baseVersion:2,page:0,layerId:"portrait",sourceHash:sha(src)})});
  assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"private, no-store");
  const result=await r.json() as {src:string;model:string};
  assert.equal(result.model,"modnet-portrait-v1");
  assert(result.src.startsWith("data:image/png;base64,"));
  const png=Buffer.from(result.src.slice(22),"base64");
  assert.equal(png[25],6);assert.equal(png.readUInt32BE(16),512);
  assert.equal(original,JSON.stringify(doc));
});

test("real worker cancellation releases capacity only after child exit and scratch cleanup",
  {skip:!realEnabled},async()=>{
  const runner=createPortraitRunner();
  const bytes=await readFile(process.env.PORTRAIT_TEST_FIXTURE!);
  const prefix="ollobu-portrait-"+sha("cancel-test").slice(0,16)+"-";
  const before=(await readdir(tmpdir())).filter(x=>x.startsWith(prefix));
  const controller=new AbortController();
  const active=runner.cutout("cancel-test",bytes,4_490_000,controller.signal);
  const timeout=setTimeout(()=>controller.abort(),100);
  await assert.rejects(active,{status:409});
  clearTimeout(timeout);
  assert.deepEqual((await readdir(tmpdir())).filter(x=>x.startsWith(prefix)),before);
  const result=await runner.cutout("cancel-test",bytes,4_490_000);
  assert.equal(result[25],6);
});
