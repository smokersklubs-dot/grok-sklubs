import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { createDoc,type GraphicDoc } from "../src/clientshared/graphicdoc.js";
import { createPortraitRunner } from "../src/portrait-matting.js";
import { createObjectRunner,parseObjectPrompt,type ObjectRunner,type ObjectPrompt } from "../src/object-cutout.js";
import { registerObjectCutoutRoutes } from "../src/portrait-matting-routes.js";
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
const prompt:ObjectPrompt={box:[35/640,60/420,290/640,365/420],points:[
  {x:140/640,y:180/420,positive:true},{x:470/640,y:250/420,positive:false}]};
function fixture(runner:ObjectRunner,src="data:image/png;base64,YQ==",state={version:2}){
  const app=new Hono<{Variables:{user:{id:string}}}>();
  app.use("*",async(c,next)=>{const id=c.req.header("x-test-owner");if(id)c.set("user",{id});await next();});
  const doc:GraphicDoc={...createDoc(),layers:[{id:"object",name:"object",type:"image",src,x:0,y:0,width:20,height:30,locked:false,visible:true,opacity:1,rotation:0}]};
  registerObjectCutoutRoutes(app,(owner,id)=>{
    if(owner!=="owner"||id!=="project")throw Object.assign(new Error(),{status:404});
    return {version:state.version,doc};
  },runner);
  const req=(patch:Record<string,unknown>={},owner="owner")=>app.request("/designs/project/object-cutout",{method:"POST",
    headers:{"content-type":"application/json","x-test-owner":owner},
    body:JSON.stringify({baseVersion:2,page:0,layerId:"object",sourceHash:hash(src),prompt,...patch})});
  return {app,req,doc};
}
test("object prompt bounds and owner/version gates; distinct mode and no mutation",async()=>{
  for(const p of [{},{points:[]},{points:[{x:0,y:0,positive:false}]},{box:[0,0,2,1]},{box:[1,0,0,1]},
    {box:[0,0,1,1],url:"https://bad"}])assert.throws(()=>parseObjectPrompt(p),{status:400});
  let calls=0;
  const f=fixture({configured:async()=>true,cutout:async(owner,input,max,p)=>{
    assert.equal(owner,"owner");assert.equal(input.toString(),"a");assert.deepEqual(p,prompt);assert(max>0);calls++;
    return Buffer.from("alpha");
  }});
  assert.equal((await f.req({},"other")).status,404);
  assert.equal((await f.req({sourceHash:"0".repeat(64)})).status,409);
  assert.equal((await f.req({baseVersion:1})).status,409);
  assert.equal((await f.req({prompt:{points:[]}})).status,400);
  assert.equal(calls,0);
  const r=await f.req();assert.equal(r.status,200);assert.equal(calls,1);
  assert.equal((await r.json() as {model:string}).model,"sam2.1-hiera-tiny-point-box-v1");
  assert.equal(f.doc.layers[0].src,"data:image/png;base64,YQ==");
  const status=await f.app.request("/designs/object-cutout/status",{headers:{"x-test-owner":"owner"}});
  assert.deepEqual(await status.json(),{configured:true,mode:"object"});
  assert.equal((await f.app.request("/designs/object-cutout/status")).status,401);
});
test("object stale after inference and disabled settings",async()=>{
  const state={version:2};
  const f=fixture({configured:async()=>true,cutout:async()=>{state.version=3;return Buffer.from("alpha");}},
    "data:image/png;base64,YQ==",state);
  assert.equal((await f.req()).status,409);
  const runner=createObjectRunner({});
  assert.equal(await runner.configured(),false);
  await assert.rejects(runner.cutout("owner",Buffer.from("x"),100,prompt),{status:503});
});
const real=!!process.env.OBJECT_TEST_FIXTURE&&!!process.env.OLLOBU_OBJECT_ENCODER;
test("real SAM2 route selects one object, shares global worker cap with portrait, cleans scratch",
  {skip:!real},async()=>{
  const bytes=await readFile(process.env.OBJECT_TEST_FIXTURE!);
  const src="data:image/png;base64,"+bytes.toString("base64");
  const runner=createObjectRunner();
  const f=fixture(runner,src);
  const before=JSON.stringify(f.doc);
  const prefix="ollobu-object-"+hash("owner").slice(0,16)+"-";
  const old=(await readdir(tmpdir())).filter(x=>x.startsWith(prefix));
  assert.equal(await runner.configured(),true);
  const active=f.req();
  // Wait until the object worker's private directory exists, then test cross-mode admission.
  for(let i=0;i<100;i++){
    if((await readdir(tmpdir())).filter(x=>x.startsWith(prefix)).length>old.length)break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  if(process.env.OLLOBU_PORTRAIT_MODEL){
    const portrait=createPortraitRunner();
    await assert.rejects(portrait.cutout("owner",bytes,4_490_000),{status:429});
  }
  const r=await active;assert.equal(r.status,200);
  const result=await r.json() as {src:string;model:string};
  assert.equal(result.model,"sam2.1-hiera-tiny-point-box-v1");
  const png=Buffer.from(result.src.slice(22),"base64");
  assert.equal(png[25],6);assert.equal(png.readUInt32BE(16),640);assert.equal(png.readUInt32BE(20),420);
  assert.equal(JSON.stringify(f.doc),before);
  assert.deepEqual((await readdir(tmpdir())).filter(x=>x.startsWith(prefix)),old);
});
