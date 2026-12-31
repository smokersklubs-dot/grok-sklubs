import type { Hono } from "hono";
import type { StoredWorkflowDraft } from "./workflow-draft-store.js";
import type { BotRecord, UserRecord } from "./store.js";
import { applyCompanionProposal, companionGraph, parseCompanionProposal, sameCompanionBase } from "./workflow-companion-proposal.ts";
type E={Variables:{user:UserRecord}};
type Access={get:(owner:string,id:string)=>StoredWorkflowDraft|null;bot:(owner:string,id:string)=>BotRecord|null|undefined};
export type PlanInput={bot:BotRecord; prompt:string; signal:AbortSignal};
export type Planner=(input:PlanInput)=>Promise<string|null>;
export function registerWorkflowCompanionRoutes(api:Hono<E>,access:Access,plan:Planner){
  const active=new Map<string,{requestId:string;workflowId:string;controller:AbortController}>();
  const seen=new Map<string,number>(); // short bounded one-use request IDs; no conversation store
  const keyOf=(owner:string,id:string,requestId:string)=>JSON.stringify([owner,id,requestId]);
  function collect(){const now=Date.now();for(const [key,expiry] of seen)if(expiry<=now)seen.delete(key);}
  api.post("/workflow-drafts/:id/companion-proposal",async c=>{
    c.header("Cache-Control","private, no-store");
    const owner=c.get("user").id,id=c.req.param("id");
    const size=Number(c.req.header("content-length")||0);
    if(!Number.isFinite(size)||size>64000)return c.json({code:"invalid"},400);
    // Bounded streaming body, including requests without Content-Length.
    let raw="";try{const reader=c.req.raw.body?.getReader();if(!reader)return c.json({code:"invalid"},400);const decoder=new TextDecoder();let bytes=0;try{for(;;){const x=await reader.read();if(x.done)break;bytes+=x.value.byteLength;if(bytes>64000){await reader.cancel();return c.json({code:"invalid"},400);}raw+=decoder.decode(x.value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}}catch{return c.json({code:"invalid"},400);}
    let b:any;try{b=JSON.parse(raw);}catch{return c.json({code:"invalid"},400);}
    if(!b||Object.keys(b).sort().join(",")!=="botId,consent,expectedRevision,history,requestId,text"||typeof b.botId!=="string"||typeof b.requestId!=="string"||!/^[a-f0-9-]{36}$/.test(b.requestId)||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<1||b.consent!==true||typeof b.text!=="string"||!b.text.trim()||b.text.length>4000||!Array.isArray(b.history)||b.history.length>6||b.history.some((m:unknown)=>!m||typeof m!=="object"||Object.keys(m).sort().join(",")!=="role,text"||!["user","companion"].includes((m as any).role)||typeof (m as any).text!=="string"||(m as any).text.length>1000))return c.json({code:"invalid"},400);
    const item=access.get(owner,id),bot=access.bot(owner,b.botId);
    if(!item||!bot||bot.userId!==owner||bot.kind!=="agent"||bot.hidden||bot.parentId||bot.listHidden)return c.json({code:"missing"},404);
    if(item.revision!==b.expectedRevision)return c.json({code:"stale"},409);
    collect();const key=keyOf(owner,id,b.requestId);
    if(seen.has(key))return c.json({code:"duplicate"},409);
    if(active.has(owner)||seen.size>=2000)return c.json({code:"busy"},409);
    seen.set(key,Date.now()+600000);
    const controller=new AbortController(),job={requestId:b.requestId,workflowId:id,controller};active.set(owner,job);
    const signal=AbortSignal.any([controller.signal,c.req.raw.signal,AbortSignal.timeout(120000)]);
    try{
      if(signal.aborted)return c.json({code:"cancelled"},409);
      const answer=await plan({bot,prompt:JSON.stringify({graph:companionGraph(item.draft),history:b.history,request:b.text}),signal});
      if(signal.aborted)return c.json({code:"cancelled"},409);
      const current=access.get(owner,id),now=access.bot(owner,b.botId);
      if(!current||current.revision!==item.revision||!sameCompanionBase(current.draft,item.draft)||!now||now.userId!==owner||now.model!==bot.model||now.hidden||now.parentId||now.listHidden)return c.json({code:"stale"},409);
      if(!answer)return c.json({code:"unavailable"},503);
      const proposal=parseCompanionProposal(answer);applyCompanionProposal(item.draft,proposal);
      return c.json({requestId:b.requestId,draftId:id,revision:item.revision,botId:bot.id,proposal,externalExecution:false,persisted:false});
    }catch{return c.json({code:signal.aborted?"cancelled":"unavailable"},signal.aborted?409:503);}
    finally{if(active.get(owner)===job)active.delete(owner);}
  });
  api.delete("/workflow-drafts/:id/companion-proposal/:requestId",c=>{
    c.header("Cache-Control","private, no-store");const owner=c.get("user").id,job=active.get(owner);
    if(!job||job.workflowId!==c.req.param("id")||job.requestId!==c.req.param("requestId"))return c.json({code:"missing"},404);
    job.controller.abort();return c.json({cancelRequested:true});
  });
}
