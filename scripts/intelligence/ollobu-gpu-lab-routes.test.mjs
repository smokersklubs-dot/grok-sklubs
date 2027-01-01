import test from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { registerLocalGpuLabRoutes,GPU_LAB_BASE } from "../../server/src/local-gpu-lab-routes.ts";
import { KAGGLE_TEXT_CASES, TEXT_CASE_DEFS } from "../../server/src/local-gpu-lab-cases.ts";
const enabled={OLLOBU_GPU_QUALIFICATION_ENABLED:"1",OLLOBU_GPU_ENABLED:"1",OLLOBU_GPU_ISOLATED_LAB:"1",
  OLLOBU_GPU_MODEL:"qwen4-35b-a3b",OLLOBU_GPU_TOKEN:"a".repeat(32),OLLOBU_GPU_MEDIA_LAB:"1"};
const fixture=(text="372", stopReason="end")=>({model:"qwen4-35b-a3b",content:[{type:"text",text}],stopReason,usage:{inputTokens:1,outputTokens:1,cachedTokens:0,costUsd:0}});
function app({env=enabled,user="owner",run=async()=>fixture(),media=async()=>({fixture:true})}={}){
  const api=new Hono();
  api.use("*",async(c,next)=>{if(user)c.set("user",{id:user});await next();});
  registerLocalGpuLabRoutes(api,()=>env,()=>"owner",run,media);
  return api;
}
function post(api,path,testCase,headers={}){
  return api.request(GPU_LAB_BASE+path,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(testCase)});
}
test("native qualification disabled by default",async()=>assert.equal((await app({env:{}}).request(GPU_LAB_BASE+"/status")).status,404));
test("owner and authenticated session required",async()=>{
  for(const [user,status] of [["other",403],[null,401]]) assert.equal((await post(app({user}),"/text",{case:"arithmetic-v1"})).status,status);
});
test("status is explicitly unverified",async()=>{
  const r=await app().request(GPU_LAB_BASE+"/status"); const j=await r.json();
  assert.equal(r.status,200);assert.equal(j.gpuUsageVerified,false);assert.equal(j.qualificationComplete,false);assert.equal(j.model,"qwen4-35b-a3b");
  assert.ok(!JSON.stringify(j).includes(enabled.OLLOBU_GPU_TOKEN));
});
test("arithmetic case uses direct text-only provider once",async()=>{
  let calls=0;
  const r=await post(app({run:async(req,json)=>{calls++;assert.deepEqual(req.tools,[]);assert.equal(req.webSearch,false);assert.equal(req.singleAttempt,true);
    assert.equal(req.userId,"owner");assert.equal(json,false);return fixture();}}),"/text",{case:"arithmetic-v1"});
  assert.equal(r.status,200); assert.equal((await r.json()).outcome,"passed"); assert.equal(calls,1);
});
test("Qwen exact JSON case requests structured mode and rejects wrong semantics",async()=>{
  const r=await post(app({run:async(req,json)=>{assert.equal(json,true);assert.match(req.messages[0].content[0].text,/Return only valid JSON/);return fixture('{"status":"ok","count":3}');}}),"/text",{case:"json-v1"});
  assert.equal(r.status,200);
  for(const raw of ['{"status":"ok","count":2}','{"status":"ok","count":3,"foo":4}','{"status":"ok","count":3} trailing']) {
    assert.equal((await post(app({run:async()=>fixture(raw)}),"/text",{case:"json-v1"})).status,422);
  }
});
test("reject truncated, wrong model and tool output",async()=>{
  for(const answer of [fixture("372","max_tokens"),{...fixture(),model:"other"},{...fixture(),content:[{type:"tool_use"}]}]){
    assert.equal((await post(app({run:async()=>answer}),"/text",{case:"arithmetic-v1"})).status,422);
  }
});
test("refuse arbitrary prompt, body, cross site and unknown case",async()=>{
  let calls=0;const a=app({run:async()=>{calls++;return fixture();}});
  for(const data of [{case:"arithmetic-v1",prompt:"custom"},{case:"x"},{case:"x".repeat(200)}])assert.ok((await post(a,"/text",data)).status>=400);
  assert.equal((await post(a,"/text",{case:"arithmetic-v1"},{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal(calls,0);
});
test("text errors fail closed without retries or exposure of upstream message",async()=>{
  let calls=0;const r=await post(app({run:async()=>{calls++;throw Error("sensitive fixture");}}),"/text",{case:"arithmetic-v1"});
  assert.equal(r.status,503);assert.equal(calls,1);assert.ok(!(await r.text()).includes("sensitive fixture"));
});
test("text/media share one non-reentrant slot",async()=>{
  let release,started;
  const waiting=new Promise(r=>release=r), entered=new Promise(r=>started=r);
  const a=app({run:async()=>{started();await waiting;return fixture();}});
  const first=post(a,"/text",{case:"arithmetic-v1"});await entered;
  assert.equal((await post(a,"/media",{case:"flux-text"})).status,429);
  release();assert.equal((await first).status,200);
});
test("Wan media requires separate opt-in and exact fixed case",async()=>{
  let calls=0;const fn=async(_env,c)=>{calls++;assert.equal(c,"wan-text");return {fixture:true};};
  assert.equal((await post(app({media:fn}),"/media",{case:"wan-text"})).status,404);
  assert.equal(calls,0);
  const r=await post(app({env:{...enabled,OLLOBU_GPU_WAN_LAB:"1"},media:fn}),"/media",{case:"wan-text"});
  assert.equal(r.status,200);assert.equal((await r.json()).qualificationComplete,false);assert.equal(calls,1);
});

const benchmarkFixtures={
  "kaggle-arithmetic":"391", "json-v1":"{\"status\":\"ok\",\"count\":3}",
  "kaggle-code":"def add(a, b):\n    \"\"\"Return the sum of a and b.\"\"\"\n    return a + b",
  "kaggle-french":"Le colis est prêt.", "kaggle-classification":"delivered", "kaggle-reasoning":"13",
};
for(const model of ["minicpm5-15b","muse-glimmer-30b","qwen4-35b-a3b"]){
  test(`fixed Kaggle suite: ${model}, 12 HTTP requests with fixtures only`,async()=>{
    let calls=0;
    let selected;
    const api=app({env:{...enabled,OLLOBU_GPU_MODEL:model},run:async(req,json)=>{
      calls++;assert.equal(req.model,model);assert.equal(req.messages[0].content[0].text,TEXT_CASE_DEFS[selected].prompt);
      assert.deepEqual(req.tools,[]);assert.equal(req.webSearch,false);assert.equal(req.singleAttempt,true);
      assert.equal(json,selected==="json-v1");
      return {...fixture(benchmarkFixtures[selected]),model};
    }});
    for(let i=0;i<2;i++)for(const c of KAGGLE_TEXT_CASES){
      selected=c;const r=await post(api,"/text",{case:c});assert.equal(r.status,200);
      const body=await r.json();assert.equal(body.outcome,"passed");assert.equal(body.gpuUsageVerified,false);assert.equal(body.qualificationComplete,false);
    }
    assert.equal(calls,12);
  });
}
test("static code scorer never executes code and rejects incorrect, fenced or extra statements",async()=>{
  for(const code of ["def add(a,b):\n    return a-b", "```python\ndef add(a,b):\n    return a+b\n```", "def add(a,b):\n    return a+b\nprint(1)", "def add(a,b):\n    import os\n    return a+b"]){
    const r=await post(app({run:async()=>fixture(code)}),"/text",{case:"kaggle-code"});assert.equal(r.status,422);
  }
});
test("reject wrong arithmetic, reasoning, negated translation and classification",async()=>{
  for(const [name,value] of [["kaggle-arithmetic","392"],["kaggle-reasoning","12"],["kaggle-french","Le colis n'est pas prêt."],["kaggle-classification","pending"]]){
    assert.equal((await post(app({run:async()=>fixture(value)}),"/text",{case:name})).status,422);
  }
});
test("qualification recommendations are read-only and cannot enable ordinary routing",async()=>{
  let calls=0;const api=app({run:async()=>{calls++;return fixture();}});
  const response=await api.request(GPU_LAB_BASE+"/status");const body=await response.json();const plan=body.qualificationPlan;
  assert.equal(plan.dispatchEnabled,false);assert.equal(plan.ordinarySelectorEnabled,false);assert.equal(plan.nativeInferenceVerified,false);
  assert.equal(plan.retainedModelCases,36);assert.equal(plan.repetitionsPerKaggleCase,2);
  assert.ok(plan.candidates.every(x=>x.nativeQualified===false));assert.deepEqual(plan.unsupported,["agent","tools","voice","vision-input"]);
  assert.equal((await post(api,"/text",{case:"fast-text"})).status,400);assert.equal(calls,0);
  assert.equal((await app({user:"other"}).request(GPU_LAB_BASE+"/status")).status,403);
});
test("existing additional native cases are mounted without executing model code",async()=>{
  const status=await app().request(GPU_LAB_BASE+"/status");
  assert.equal((await status.json()).textCases.length,11);
  for(const [name,value] of [["coding-v1","s[::-1]"],["french-v1","Paris"],["classification-v1","delivered"],["reasoning-v1","13"]]){
    let calls=0;
    const r=await post(app({run:async(req,json)=>{calls++;assert.equal(json,false);assert.equal(req.webSearch,false);assert.deepEqual(req.tools,[]);assert.equal(req.messages[0].content[0].text,TEXT_CASE_DEFS[name].prompt);return fixture(value);}}),"/text",{case:name});
    assert.equal(r.status,200);assert.equal((await r.json()).gpuUsageVerified,false);
    assert.equal(calls,1);
    assert.equal((await post(app({run:async()=>fixture("wrong")}),"/text",{case:name})).status,422);
    assert.equal((await post(app({run:async()=>fixture(value+" extra")}),"/text",{case:name})).status,422);
  }
});
