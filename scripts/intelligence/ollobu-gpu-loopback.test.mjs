import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { Hono } from "hono";
import { registerLocalGpuLabRoutes, GPU_LAB_BASE } from "../../server/src/local-gpu-lab-routes.ts";
import { localGpuLabRequest } from "../../server/src/local-gpu-lab-client.ts";

// Real loopback transport with synthetic SSE. No model or CUDA is involved.
async function lab(t, mode="normal", model="qwen4-35b-a3b") {
  const calls=[];
  const token=randomBytes(32).toString("hex");
  const server=createServer(async(req,res)=>{
    const call={path:req.url,method:req.method,authorized:req.headers.authorization==="Bearer "+token};
    calls.push(call);
    if (!call.authorized || mode==="denied") return res.writeHead(401).end();
    if (mode==="starting" && calls.length===1 || mode==="busy") return res.writeHead(503).end();
    if (mode==="postfailed" && req.method==="POST") return res.writeHead(503).end();
    if (mode==="redirect") return res.writeHead(302,{location:"/forbidden"}).end();
    if (mode==="oversized") return res.end(JSON.stringify({data:[{id:model}]}).padEnd(10_000_000)+"invalid");
    if (req.url==="/v1/models") return res.end(JSON.stringify({data:[{id:mode==="wrong"?"other":model}]}));
    if (req.url!=="/v1/chat/completions") return res.writeHead(404).end();
    let data="";
    for await(const part of req) data+=part;
    call.body=JSON.parse(data);
    res.writeHead(200,{"content-type":"text/event-stream"});
    const emit=(delta,finish_reason=null)=>res.write("data: "+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+"\n\n");
    for(const content of call.body.response_format ? (mode==="invalid-json" ? ["{took:Ġ3,Ġcount:Ġ3}"] : ['{"status":"ok",','"count":3}']) : ["37","2"]) emit({content});
    if(mode==="interrupted") return res.end();
    emit({},mode==="short"?"length":"stop");
    res.end("data: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const close=()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  t.after(()=>server.listening ? close() : undefined);
  const env={OLLOBU_GPU_QUALIFICATION_ENABLED:"1",OLLOBU_GPU_ENABLED:"1",OLLOBU_GPU_ISOLATED_LAB:"1",
    OLLOBU_GPU_MODEL:model,OLLOBU_GPU_TOKEN:token,OLLOBU_GPU_PORT:String(server.address().port)};
  const api=new Hono();
  api.use("*",async(c,next)=>{c.set("user",{id:mode==="guest"?"guest":"owner"});await next();});
  registerLocalGpuLabRoutes(api,()=>env,()=>"owner",(req,json)=>localGpuLabRequest(env,"owner",req,json),async()=>assert.fail());
  const post=(path="/probe",name="worker-v1")=>api.request(GPU_LAB_BASE+path,{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({case:name})});
  return {calls,post,close};
}

test("discovery alone never qualifies GPU usage",async t=>{
  const {post,calls}=await lab(t);
  assert.deepEqual(await (await post()).json(),{state:"model_listed",model:"qwen4-35b-a3b",
    inferencePerformed:false,gpuUsageVerified:false,qualificationComplete:false});
  assert.deepEqual(calls,[{path:"/v1/models",method:"GET",authorized:true}]);
});
for(const mode of ["guest","wrong","denied","redirect","oversized","offline"]) test("reject "+mode,async t=>{
  const {post,calls,close}=await lab(t,mode);
  if(mode==="offline") await close();
  const r=await post();
  assert.equal(r.status,mode==="guest"?403:503);
  assert.equal((await r.json()).qualificationComplete,false);
  assert.equal(calls.length,["guest","offline"].includes(mode)?0:1);
});
for(const model of ["minicpm5-15b","muse-glimmer-30b","qwen4-35b-a3b"]) test("synthetic arithmetic SSE "+model,async t=>{
  const {post,calls}=await lab(t,"normal",model);
  const r=await post("/text","arithmetic-v1");
  assert.equal((await r.json()).outcome,"passed");
  assert.deepEqual(calls.map(c=>c.path),["/v1/models","/v1/chat/completions"]);
  assert.ok(calls.every(c=>c.authorized));
  assert.equal(calls[1].body.model,model);
  assert.equal(calls[1].body.stream,true);
  assert.ok(!calls[1].body.tools?.length);
});
for(const mode of ["normal","short","interrupted"]) test("synthetic Qwen JSON SSE "+mode,async t=>{
  const {post,calls}=await lab(t,mode);
  const r=await post("/text","json-v1");
  assert.equal(calls.length,2);
  assert.equal(calls[1].body.response_format.type,"json_object");
  assert.equal(r.status,mode==="normal"?200:503);
  assert.equal((await r.json()).outcome,mode==="normal"?"passed":"failed");
});

test("transient discovery failure recovers with a single generation", async t=>{
  const {post,calls}=await lab(t,"starting");
  assert.equal((await post("/text","arithmetic-v1")).status,200);
  assert.deepEqual(calls.map(x=>x.method),["GET","GET","POST"]);
});
for (const [mode,code,count] of [["busy","worker_not_ready",3],["wrong","worker_model_missing",1],["denied","worker_access_denied",1],["offline","worker_offline",0]]) {
  test("discovery diagnosis "+mode,async t=>{
    const {post,close,calls}=await lab(t,mode);
    if(mode==="offline")await close();
    const res=await post();
    assert.equal(res.status,503);
    assert.deepEqual(await res.json(),{outcome:"failed",code,qualificationComplete:false});
    assert.equal(calls.length,count);
  });
}
test("a failed generation cannot be replayed",async t=>{
  const {post,calls}=await lab(t,"postfailed");
  assert.equal((await post("/text","arithmetic-v1")).status,503);
  assert.deepEqual(calls.map(x=>x.method),["GET","POST"]);
});

test("completed malformed V7 DeepSeek-style synthetic JSON is not a worker outage",async t=>{
  const {post,calls}=await lab(t,"invalid-json");
  const r=await post("/text","json-v1");
  assert.equal(r.status,422);
  assert.deepEqual(await r.json(),{outcome:"failed",code:"invalid_model_json",qualificationComplete:false});
  assert.deepEqual(calls.map(x=>x.method),["GET","POST"]);
});
