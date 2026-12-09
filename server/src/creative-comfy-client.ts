import {parseCreativeJob,workflowHash,type CreativeJob} from "./creative-job-state.js";
import {randomBytes} from "node:crypto";
import {buildComfyTextWorkflow,type ApprovedCheckpoint} from "./creative-image-workflow.js";
import {inspectCreativeImage,IMAGE_INSPECTION_LIMITS} from "./creative-image-inspection.js";
// Only trusted host code may construct the transport. It must enforce owner/worker isolation,
// fixed origin, no redirects, no internet egress and actual model hash/license verification.
// This module does not configure endpoints, start a worker, or expose a model-facing execution tool.
export type ComfyTransport=(path:string,init:{method:"GET"|"POST";body?:string;signal:AbortSignal})=>Promise<Response>;
type Job={promptId:string;prefix:string;width:number;height:number;sceneDigest:string;checkpointDigest:string};
const fail=():never=>{throw new Error("Invalid Comfy worker response");};
const isRecord=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const promptId=(x:unknown):string=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)?x:fail();
async function readBounded(r:Response,max:number){
 if(!r.ok||r.redirected)throw new Error("Comfy worker request failed");
 if(Number(r.headers.get("content-length")??0)>max)throw new Error("Worker response too large");
 const reader=r.body?.getReader();if(!reader)return fail();
 const chunks:Buffer[]=[];let total=0;
 try{while(true){const next=await reader.read();if(next.done)break;total+=next.value.byteLength;if(total>max||chunks.length>=16384)throw new Error("Worker response limit");chunks.push(Buffer.from(next.value));}return Buffer.concat(chunks,total);}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function json(r:Response){return JSON.parse((await readBounded(r,1_000_000)).toString("utf8")) as unknown;}
export function createComfyImageClient(transport:ComfyTransport,approved:ApprovedCheckpoint){
 const jobs=new Map<string,Job>();const active=new Set<string>();let submitting=false;
 const request=(path:string,method:"GET"|"POST",signal:AbortSignal,body?:string)=>transport(path,{method,signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),...(body===undefined?{}:{body})});
 const requiredNodes=["CheckpointLoaderSimple","CLIPTextEncode","EmptyLatentImage","KSampler","VAEDecode","SaveImage"] as const;
 return {
  async preflight(signal:AbortSignal){
   signal.throwIfAborted();
   const missing:string[]=[];let checkpointListed=false;
   for(const node of requiredNodes){
    const value=await json(await request("/object_info/"+node,"GET",signal));
    if(!isRecord(value)||!Object.hasOwn(value,node)||!isRecord(value[node])){missing.push(node);continue;}
    if(node==="CheckpointLoaderSimple"){
     const entry=value[node] as Record<string,unknown>,input=entry.input;
     if(isRecord(input)&&isRecord(input.required)&&Array.isArray(input.required.ckpt_name)&&Array.isArray(input.required.ckpt_name[0]))checkpointListed=input.required.ckpt_name[0].includes(approved.file);
    }
   }
   return {nodesPresent:missing.length===0,missing,checkpointListed,compatibleCandidate:missing.length===0&&checkpointListed,checkpointDigestVerified:false,executionAuthorized:false};
  },
  // Trusted host only. Restore persisted identity; this does not contact or submit to the worker.
  restoreTrackedJob(raw:CreativeJob){
   const s=parseCreativeJob(raw);
   if(s.checkpointDigest!==approved.sha256||s.phase==="prepared"||s.phase==="failed"||jobs.size>=10||jobs.has(s.id))throw Error("Job restoration refused");
   jobs.set(s.id,{promptId:s.id,prefix:s.prefix,width:s.width,height:s.height,sceneDigest:s.sceneDigest,checkpointDigest:s.checkpointDigest});
  },
  // Requires a pinned worker revision that accepts caller-provided prompt_id. Persist 'submitting' BEFORE this call.
  async submitTracked(input:unknown,raw:CreativeJob,signal:AbortSignal){
   signal.throwIfAborted();const s=parseCreativeJob(raw);
   if(s.phase!=="submitting"||submitting||jobs.has(s.id)||jobs.size>=10)throw Error("Tracked submission refused");
   const workflow=buildComfyTextWorkflow(input,approved,s.id.replace(/-/g,""));
   if(workflowHash(workflow.prompt)!==s.workflowDigest||workflow.checkpointDigest!==s.checkpointDigest||workflow.sceneDigest!==s.sceneDigest||workflow.width!==s.width||workflow.height!==s.height)throw Error("Workflow does not match persisted identity");
   submitting=true;
   try{
    const r=await json(await request("/prompt","POST",signal,JSON.stringify({prompt:workflow.prompt,prompt_id:s.id})));
    if(!isRecord(r)||promptId(r.prompt_id)!==s.id)throw Error("Worker did not confirm requested job identity; reconcile manually");
    jobs.set(s.id,{promptId:s.id,prefix:s.prefix,width:s.width,height:s.height,sceneDigest:s.sceneDigest,checkpointDigest:s.checkpointDigest});
    return {promptId:s.id,state:"submitted" as const};
   }finally{submitting=false;}
  },
  // Targeted endpoint only. 'cancelled:true' is dispatch acknowledgement, not terminal confirmation.
  async requestTrackedCancel(id:string,signal:AbortSignal){
   if(!jobs.has(promptId(id))||active.has(id))throw Error("Unknown or busy session job");
   active.add(id);
   try{
    const r=await json(await request("/api/jobs/"+id+"/cancel","POST",signal));
    if(!isRecord(r)||typeof r.cancelled!=="boolean")return fail();
    return {dispatched:r.cancelled,terminal:false as const};
   }finally{active.delete(id);}
  },
  async submit(input:unknown,signal:AbortSignal){
   signal.throwIfAborted();if(submitting||jobs.size>=10)throw new Error("Worker session limit");
   const workflow=buildComfyTextWorkflow(input,approved,randomBytes(16).toString("hex"));
   submitting=true;
   try{
    // Never automatically resubmit: timeout may mean the worker already queued the request.
    const r=await json(await request("/prompt","POST",signal,JSON.stringify({prompt:workflow.prompt})));
    if(!isRecord(r))return fail();const id=promptId(r.prompt_id);
    if(jobs.has(id))return fail();
    jobs.set(id,{promptId:id,prefix:workflow.prefix,width:workflow.width,height:workflow.height,sceneDigest:workflow.sceneDigest,checkpointDigest:workflow.checkpointDigest});
    return {promptId:id,state:"submitted" as const};
   }finally{submitting=false;}
  },
  async poll(id:string,signal:AbortSignal){
   const job=jobs.get(promptId(id));if(!job)throw new Error("Unknown session job");
   if(active.has(id))throw new Error("Job already being checked");active.add(id);
   try{
    const r=await json(await request("/history/"+id,"GET",signal));
    if(!isRecord(r))return fail();
    if(!Object.hasOwn(r,id))return {state:"pending-or-unknown" as const};
    const h=r[id];if(!isRecord(h)||!isRecord(h.status))return fail();
    if(h.status.status_str==="error"||h.status.status_str==="interrupted")return {state:"failed" as const};
    if(h.status.completed!==true||h.status.status_str!=="success")return {state:"pending-or-unknown" as const};
    if(!isRecord(h.outputs)||!isRecord(h.outputs["7"])||!Array.isArray(h.outputs["7"].images)||h.outputs["7"].images.length!==1)return fail();
    const image=h.outputs["7"].images[0];
    if(!isRecord(image)||image.type!=="output"||image.subfolder!==""||typeof image.filename!=="string"||!new RegExp("^"+job.prefix+"_[0-9]{5,10}_?\\.png$").test(image.filename))return fail();
    const query=new URLSearchParams({filename:image.filename,subfolder:"",type:"output"});
    const bytes=await readBounded(await request("/view?"+query.toString(),"GET",signal),IMAGE_INSPECTION_LIMITS.bytes);
    const report=await inspectCreativeImage(bytes);
    if(report.format!=="png"||report.width!==job.width||report.height!==job.height)return fail();
    return {state:"image-retrieved" as const,bytes,report,sceneDigest:job.sceneDigest,checkpointDigest:job.checkpointDigest};
   }finally{active.delete(id);}
  },
  // Release local tracking only. Does not stop the remote job. Never call global /interrupt or clear a shared queue.
  forget(id:string){if(active.has(id))throw new Error("Job is being checked");return jobs.delete(promptId(id));}
 };
}
