import {prepareConversationCompute} from "./creative-compute-conversation.js";
import {computeConversationScope,type DeliveryScope} from "./creative-compute-scope.js";
import type {createCreativeQueue} from "./creative-compute-queue.js";
type Queue=ReturnType<typeof createCreativeQueue>;
type Job=ReturnType<Queue["read"]>;
export type ExecutionGrant={id:string;userId:string;botId:string;generation:number;thread:number;digest:string;expiresAt:number};
type AuthAction="submit"|"status"|"cancel";
export type ConversationComputePorts={
 // Must derive from authenticated session and actual bot ownership/privacy, not model input.
 authorize:(scope:DeliveryScope,action:AuthAction)=>boolean;
 // Must verify a durable, authentic, explicitly approved grant for exact plan digest and scope.
 // Return null on stale/revoked/unknown grant. Grant ID is the stable idempotency key.
 grant:(scope:DeliveryScope,grantId:string)=>ExecutionGrant|null;
 // Operator-controlled admission configuration; true only when real execution infrastructure exists.
 ready:()=>boolean;
};
const fail=():never=>{throw Error("conversation-compute-refused");};
const publicView=(j:Job)=>({id:j.id,operation:j.operation,state:j.state,progress:j.progress,updatedAt:j.updated,createdAt:j.created,artifactVerified:j.state==="succeeded"&&j.artifact!==null,delivered:false});
const terminal=new Set(["succeeded","failed","cancelled","quarantined"]);
function pause(ms:number,signal:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  if(signal.aborted){reject(Error("cancelled"));return;}
  const abort=()=>{clearTimeout(timer);signal.removeEventListener("abort",abort);reject(Error("cancelled"));};
  const timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve();},ms);
  signal.addEventListener("abort",abort,{once:true});
 });
}
// Host service only. No public HTTP route or agent tool is enabled by this module.
export function createConversationComputeService(queue:Queue,ports:ConversationComputePorts,options:{enabled?:boolean;clock?:()=>number}={}){
 const clock=options.clock??Date.now;
 const check=(s:DeliveryScope,action:AuthAction)=>{
  if(options.enabled!==true||s.thread!==0||ports.authorize(s,action)!==true)return fail();
  return computeConversationScope(s);
 };
 return {
  submit(s:DeliveryScope,raw:unknown,grantId:string){
   const scope=check(s,"submit");
   if(ports.ready()!==true||typeof grantId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(grantId))return fail();
   const r=prepareConversationCompute(raw),p=r.plan,g=ports.grant(s,grantId);
   if(!g||g.id!==grantId||g.userId!==s.userId||g.botId!==s.botId||g.generation!==s.generation||g.thread!==s.thread||g.digest!==r.digest||!Number.isSafeInteger(g.expiresAt)||g.expiresAt<=clock()||g.expiresAt>clock()+300000)return fail();
   // Only qualified candidate operations with bounded input. GPU and browser are separate paths.
   if(!["blender-render","blender-cloth","godot-export"].includes(p.operation)||p.format!=="glb")return fail();
   const engine=p.operation==="godot-export"?"godot-linux":"blender-cpu";
   const bytes=Buffer.from(JSON.stringify(p));
   // Conservative fixed reservation; real central policy must approve it independently.
   const job=queue.enqueue(scope,{key:grantId,operation:p.operation,engine,inputDigest:r.digest,priority:0,units:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0}},bytes);
   return publicView(job);
  },
  status(s:DeliveryScope,id:string){return publicView(queue.read(check(s,"status"),id));},
  list(s:DeliveryScope){return queue.list(check(s,"status")).map(publicView);},
  cancel(s:DeliveryScope,id:string){return publicView(queue.cancel(check(s,"cancel"),id));},
  async *watch(s:DeliveryScope,id:string,signal:AbortSignal,intervalMs=1000){
   if(!Number.isSafeInteger(intervalMs)||intervalMs<100||intervalMs>5000)return fail();
   const deadline=AbortSignal.any([signal,AbortSignal.timeout(60000)]);
   let previous="";
   while(!deadline.aborted){
    const value=publicView(queue.read(check(s,"status"),id)),key=JSON.stringify(value);
    if(key!==previous){previous=key;yield value;}
    if(terminal.has(value.state))return;
    try{await pause(intervalMs,deadline);}catch{return;}
   }
  }
 };
}
