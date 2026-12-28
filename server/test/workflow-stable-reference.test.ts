import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkflowDraft } from "../src/workflow-draft.js";
const dataDir=mkdtempSync(join(tmpdir(),"ollobu-wf-stable-"));
process.env.DATA_DIR=dataDir;
process.env.SESSION_SECRET="fixture-stable-reference-secret-long";
after(()=>rmSync(dataDir,{recursive:true,force:true}));
const { users }=await import("../src/store.js");
const { hashPassword,createSession }=await import("../src/auth.js");
const { runWorkflow,checkRunnable }=await import("../src/workflow-runner.js");
const { fillJson,fillUrl,lookupWorkflowReference,resolveRequest }=await import("../src/workflow-http.js");
const { api }=await import("../src/routes.js");
const owner=users.create("stable-map@example.test","Owner",hashPassword("sample-password-1"),"en");
const other=users.create("other-stable-map@example.test","Other",hashPassword("sample-password-2"),"en");
const seen:{url:string;method:string;body:unknown}[]=[];
const fetcher=async(url:string|URL,init?:RequestInit)=>{
  seen.push({url:String(url),method:init?.method??"",body:init?.body?JSON.parse(String(init.body)):null});
  if(String(url).includes("/fail"))return new Response('{"error":"fixture"}',{status:500,headers:{"content-type":"application/json"}});
  return new Response('{"ok":true}',{status:200,headers:{"content-type":"application/json"}});
};
const draft=(nodes:WorkflowDraft["nodes"],edges:WorkflowDraft["edges"],id="wf-stable"):WorkflowDraft=>({id,ownerId:owner.id,version:1,status:"draft",nodes,edges});
const edge=(source:string,target:string)=>({id:source+"_"+target,source,target});
const trigger={id:"start",kind:"trigger" as const,label:"Start",config:{input:{quantity:42,enabled:true,items:[1,2],nested:{a:"x"},nil:null,choice:false,site:"evil.example.test"}}};
const local=(id:string,label:string)=>({id,kind:"action" as const,label,config:{operation:{kind:"select",path:""}}});
const http=(id:string,label:string,operation:Record<string,unknown>,config:Record<string,unknown>={})=>({id,kind:"action" as const,label,config:{...config,operation:{kind:"http",retries:0,...operation}}});
const base="https://api.example.test/v1";
const execute=(d:WorkflowDraft)=>runWorkflow(d,owner.id,{source:"manual",revision:1,fetcher:fetcher as any});

test("ID-based references survive rename and homonyms, resolve typed input in the actual runner",async()=>{
  const graph=draft([trigger,local("source","Same label"),http("call","Same label",{method:"POST",url:base+"?qty={{#source/quantity}}",body:{mode:"json",value:{quantity:"{{#source/quantity}}",enabled:"{{#source/enabled}}",items:"{{#source/items}}",nested:"{{#source/nested}}",nil:"{{#source/nil}}"}}})],[edge("start","source"),edge("source","call")]);
  const before=seen.length;
  const one=await execute(graph);assert.equal(one.status,"ok",one.error);
  graph.nodes[1]!.label="Renamed / another name";
  const two=await execute(graph);assert.equal(two.status,"ok",two.error);
  assert.equal(seen.length,before+2);
  assert.deepEqual(seen.slice(-2).map(x=>[x.url,x.body]),Array(2).fill([base+"?qty=42",{quantity:42,enabled:true,items:[1,2],nested:{a:"x"},nil:null}]));
});
test("deleted/sibling/future/malformed IDs and dynamic hosts are rejected before any runner output request",async()=>{
  const before=seen.length;
  const graph=(ref:string,url=base)=>draft([trigger,local("left","Left"),local("right","Right"),http("call","Call",{method:"POST",url,body:{mode:"json",value:{quantity:ref}}})],[edge("start","left"),edge("start","right"),edge("left","call")]);
  for(const ref of ["{{#deleted/quantity}}","{{#right/quantity}}","{{#call/quantity}}","{{#left/constructor}}","{{#left/bad~2}}","{{#left/quantity"]){
    assert.throws(()=>checkRunnable(graph(ref)),/Référence de bloc invalide/);
    await assert.rejects(execute(graph(ref)),/Référence de bloc invalide/);
  }
  await assert.rejects(execute(graph("{{#left/quantity}}","https://{{/site}}/v1")),/Référence de bloc invalide/);
  assert.equal(seen.length,before);
});
test("a static ancestor on the unchosen branch is never a runtime source",async()=>{
  const before=seen.length;
  const d=draft([trigger,{id:"choice",kind:"condition",label:"Choice",config:{test:{path:"/choice",op:"eq",value:true},branches:{yes:"left",no:"right"}}},local("left","Left"),local("right","Right"),http("call","Call",{url:base+"?n={{#left/quantity}}"})],[edge("start","choice"),edge("choice","left"),edge("choice","right"),edge("left","call"),edge("right","call")]);
  checkRunnable(d);
  const run=await execute(d);assert.equal(run.status,"error");assert.match(run.error,/absent des données/);
  assert.equal(run.steps.find(s=>s.nodeId==="left")?.status,"skipped");
  assert.equal(seen.length,before);
});
test("a failed source continued with an error object cannot masquerade as a successful output",async()=>{
  const before=seen.length;
  const d=draft([trigger,http("fail","Failed",{url:base+"/fail"},{onError:"continue"}),http("call","Call",{method:"POST",url:base,body:{mode:"json",value:{payload:"{{#fail}}"}}})],[edge("start","fail"),edge("fail","call")]);
  const run=await execute(d);
  assert.equal(run.status,"error");assert.match(run.error,/absente des données (?:actives|reçues)/);
  assert.equal(seen.length,before+1);
  assert.ok(seen.at(-1)?.url.endsWith("/fail"));
});
test("no label fallback, no prototype/array pseudo-property, null distinct from missing, legacy behavior preserved",()=>{
  assert.equal(lookupWorkflowReference({},"#id/qty",{id:{qty:99}},{other:{qty:12}}),undefined);
  assert.equal(lookupWorkflowReference({},"#id/list/length",undefined,{id:{list:[1,2]}}),undefined);
  assert.equal(lookupWorkflowReference({},"#id/list/01",undefined,{id:{list:[1,2]}}),undefined);
  assert.equal(lookupWorkflowReference({},"#id/list/1",undefined,{id:{list:[1,2]}}),2);
  assert.equal(fillJson("{{#id/nil}}",{},undefined,{id:{nil:null}}),null);
  assert.throws(()=>fillJson("{{#id/missing}}",{},undefined,{id:{}}),/absente/);
  assert.throws(()=>fillJson("prefix {{#id/missing}}",{},undefined,{id:{}}),/absente/);
  assert.equal(fillJson("{{/missing}}",{}),null);
  assert.equal(fillJson("{{@Source/q}}",{},{Source:{q:4}}),4);
  assert.equal(fillUrl("https://api.example.test/?q={{#id/q}}",{},undefined,{id:{q:"//evil.test?a=b"}}),"https://api.example.test/?q=%2F%2Fevil.test%3Fa%3Db");
  assert.throws(()=>resolveRequest({kind:"http",method:"POST",url:"{{/site}}",body:{mode:"json",value:{a:"{{#id/q}}"}}},{site:base},undefined,{id:{q:1}}),/HTTPS fixe/);
});
test("conversion of a mapped draft into an unqualified chantier is rejected on actual authenticated route",async()=>{
  const d=draft([trigger,http("call","Call",{url:base+"?q={{#start/quantity}}"})],[edge("start","call")],"wf_chantier_stable");
  const call=(method:string,path:string,body:unknown,token:string)=>api.request(path,{method,headers:{"content-type":"application/json",cookie:"sklubot_session="+token},body:JSON.stringify(body)});
  const token=createSession(owner.id).token,foreign=createSession(other.id).token;
  const created=await call("POST","/workflow-drafts",d,token);
  assert.equal(created.status,201,await created.text());
  const denied=await call("POST","/workflow-drafts/"+d.id+"/chantier-proposal",{expectedRevision:1},token);
  assert.equal(denied.status,400);assert.match(await denied.text(),/aucun chantier/);
  const outside=await call("POST","/workflow-drafts/"+d.id+"/chantier-proposal",{expectedRevision:1},foreign);
  assert.equal(outside.status,404);
});
