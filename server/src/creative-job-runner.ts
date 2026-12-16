import {createComfyImageClient,type ComfyTransport} from "./creative-comfy-client.js";
import {prepareCreativeJob,workflowHash,type CreativeJob} from "./creative-job-state.js";
import {creativeJobStore,type CreativeJobScope} from "./creative-job-store.js";
import {buildComfyTextWorkflow,type ApprovedCheckpoint} from "./creative-image-workflow.js";
// Host-only contract, not model input or proof of authorization. The future binding must enforce
// these assertions against a dedicated worker and real owner approval before constructing this runner.
export type QualifiedCreativeWorker={scope:CreativeJobScope;transport:ComfyTransport;checkpoint:ApprovedCheckpoint;qualifiedProtocol:true;dedicatedOwnerWorker:true;checkpointIdentityVerified:true};
const running=new Set<string>();
export function createCreativeJobRunner(worker:QualifiedCreativeWorker){
 const {scope,transport,checkpoint}=worker;
 if(worker.qualifiedProtocol!==true||worker.dedicatedOwnerWorker!==true||worker.checkpointIdentityVerified!==true||!checkpoint.licenseReviewed)throw Error("Worker not qualified");
 const read=(id:string)=>creativeJobStore.read(scope,id);
 const step=(s:CreativeJob,phase:Parameters<typeof creativeJobStore.transition>[3],digest:string|null=null)=>creativeJobStore.transition(scope,s.id,s.revision,phase,digest);
 async function exclusive<T>(id:string,work:()=>Promise<T>){
  if(running.has(id)||running.size>=2)throw Error("Creative job busy");
  running.add(id);try{return await work();}finally{running.delete(id);}
 }
 return {
  // Call only after explicit user approval bound to the exact workflow and worker.
  prepare(input:unknown){const prepared=prepareCreativeJob(input,checkpoint,scope.workerId);return creativeJobStore.create(scope,prepared.state);},
  async submit(id:string,input:unknown,expectedRevision:number,signal:AbortSignal){
   return exclusive(id,async()=>{
    let s=read(id);if(s.phase!=="prepared"||s.revision!==expectedRevision)throw Error("Job not eligible for submission");
    const workflow=buildComfyTextWorkflow(input,checkpoint,id.replace(/-/g,""));
    if(workflowHash(workflow.prompt)!==s.workflowDigest)throw Error("Workflow changed");
    const client=createComfyImageClient(transport,checkpoint);
    const preflight=await client.preflight(signal);if(!preflight.compatibleCandidate)throw Error("Worker inventory mismatch");
    signal.throwIfAborted();
    s=step(s,"submitting"); // Commit before touching the remote queue.
    try{await client.submitTracked(input,s,signal);}catch{ return step(s,"submission-unknown"); }
    return step(s,"submitted");
   });
  },
  async reconcile(id:string,signal:AbortSignal){
   return exclusive(id,async()=>{
    const s=read(id);
    if(!["submitted","submission-unknown","cancel-requested","cancel-dispatched","cancel-unknown","output-verified"].includes(s.phase))throw Error("Job not eligible for reconciliation");
    const client=createComfyImageClient(transport,checkpoint);client.restoreTrackedJob(s);
    const result=await client.poll(id,signal);signal.throwIfAborted();
    // A missing history record never proves failure, cancellation or that the job did not run.
    if(result.state==="pending-or-unknown")return {job:s,result,delivered:false};
    if(result.state==="failed"){if(s.phase==="output-verified")throw Error("Worker history changed");return {job:step(s,"failed"),result,delivered:false};}
    if(s.phase==="output-verified"&&s.outputDigest!==result.report.sha256)throw Error("Verified output bytes changed");
    const job=s.phase==="output-verified"?s:step(s,"output-verified",result.report.sha256);
    return {job,result,delivered:false}; // caller must still deliver privately, with provenance and quota checks.
   });
  },
  // Recovery is operator-only and must be invoked after confirming the old process has stopped.
  recoverInterrupted(id:string){if(running.has(id))throw Error("Job busy");return creativeJobStore.recover(scope,id);},
  async requestCancel(id:string,expectedRevision:number,signal:AbortSignal){
   return exclusive(id,async()=>{
    let s=read(id);
    if(s.revision!==expectedRevision||!["submitted","submission-unknown"].includes(s.phase))throw Error("Cancel not eligible");
    const client=createComfyImageClient(transport,checkpoint);client.restoreTrackedJob(s);
    signal.throwIfAborted();s=step(s,"cancel-requested");
    try{const r=await client.requestTrackedCancel(id,signal);return step(s,r.dispatched?"cancel-dispatched":"cancel-unknown");}
    catch{return step(s,"cancel-unknown");}
   });
  }
 };
}
