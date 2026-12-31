import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import type { UserRecord } from "../src/store.js";
import { registerWorkflowCompanionRoutes } from "../src/workflow-companion-routes.ts";
const draft={id:"workflow",ownerId:"owner",version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"Start",config:{pinned:{secret:"private"}}}],edges:[]};
const bot={id:"bot",userId:"owner",kind:"agent",model:"explicit-trial",hidden:false,parentId:null,listHidden:false};
const requestId="12345678-1234-1234-1234-123456789012";
const valid={botId:"bot",consent:true,expectedRevision:1,requestId,history:[],text:"Add an approval"};
const answer=JSON.stringify({message:"Review",operations:[{op:"add",id:"approval",kind:"approval",label:"Approval"},{op:"link",id:"edge",source:"start",target:"approval"}]});
function fixture(planner:(x:any)=>Promise<string|null>){
  let revision=1,available=true;let calls=0;
  const app=new Hono<{Variables:{user:UserRecord}}>();
  // Real Hono request/route/body/status behavior; synthetic authenticated identity from fixture middleware.
  app.use("*",async(c,next)=>{c.set("user",{id:c.req.header("X-Fixture-Owner")||"owner"} as UserRecord);await next();});
  registerWorkflowCompanionRoutes(app,{get:(owner:string,id:string)=>owner==="owner"&&id==="workflow"?{draft,revision}:null,bot:(owner:string,id:string)=>available&&owner==="owner"&&id==="bot"?bot:null} as any,async p=>{calls++;return planner(p)});
  const hit=async(method:string,body:any,owner="owner")=>{
    const route="/workflow-drafts/workflow/companion-proposal"+(method==="delete"?"/"+requestId:"");
    const res=await app.request(route,{method:method==="post"?"POST":"DELETE",headers:{"X-Fixture-Owner":owner,"Content-Type":"application/json"},...(method==="post"?{body:JSON.stringify(body)}:{})});
    return {data:await res.json(),status:res.status};
  };
  return {hit,rev:()=>revision++,revoke:()=>available=false,calls:()=>calls};
}
test("owner scoped proposal only; data minimized, externalExecution and persisted false, no mutation",async()=>{const f=fixture(async ({prompt})=>{assert(!prompt.includes("private"));return answer;});const result=await f.hit("post",valid);assert.equal(result.status,200);assert.equal(result.data.externalExecution,false);assert.equal(result.data.persisted,false);assert.equal(result.data.proposal.operations.length,2);assert.equal(draft.nodes.length,1);assert.equal((await f.hit("post",valid,"other")).status,404);assert.equal((await f.hit("post",valid)).status,409);assert.equal(f.calls(),1);});
test("stale revision, no consent and malicious output are refused",async()=>{const f=fixture(async()=>JSON.stringify({message:"x",operations:[{op:"activate",id:"start"}]}));assert.equal((await f.hit("post",{...valid,expectedRevision:2})).status,409);assert.equal((await f.hit("post",{...valid,consent:false})).status,400);assert.equal((await f.hit("post",valid)).status,503);assert.equal(f.calls(),1);});
test("in-flight Stop, cross-account cancel and busy are scoped",async()=>{let entered!:()=>void;const ready=new Promise<void>(r=>entered=r);const f=fixture(async ({signal})=>{entered();return await new Promise(resolve=>signal.addEventListener("abort",()=>resolve(answer),{once:true}));});const p=f.hit("post",valid);await ready;assert.equal((await f.hit("post",valid)).status,409);assert.equal((await f.hit("delete",null,"other")).status,404);assert.equal((await f.hit("delete",null)).data.cancelRequested,true);assert.equal((await p).data.code,"cancelled");assert.equal(draft.nodes.length,1);});
test("mid-flight revision or companion revocation refuses late result",async()=>{for(const change of ["rev","revoke"] as const){let entered!:()=>void,finish!:(s:string)=>void;const ready=new Promise<void>(r=>entered=r);const f=fixture(async ()=>{entered();return await new Promise<string>(r=>finish=r);});const p=f.hit("post",valid);await ready;f[change]();finish(answer);assert.equal((await p).status,409);}});
