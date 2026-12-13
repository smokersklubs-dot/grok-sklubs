import {randomUUID,createHash} from "node:crypto";
import {buildComfyTextWorkflow,type ApprovedCheckpoint} from "./creative-image-workflow.js";
export type CreativeJobPhase="prepared"|"submitting"|"submitted"|"submission-unknown"|"cancel-requested"|"cancel-dispatched"|"cancel-unknown"|"failed"|"output-verified";
export type CreativeJob={version:1;id:string;workerId:string;revision:number;phase:CreativeJobPhase;prefix:string;width:number;height:number;sceneDigest:string;checkpointDigest:string;workflowDigest:string;outputDigest:string|null};
const fail=():never=>{throw new Error("Invalid creative job");};
export function validJobId(v:unknown):string{if(typeof v!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v))return fail();return v;}
const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v)?v:fail();
export function parseCreativeJob(raw:unknown):CreativeJob{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return fail();
 const o=raw as Record<string,unknown>,keys=["version","id","workerId","revision","phase","prefix","width","height","sceneDigest","checkpointDigest","workflowDigest","outputDigest"];
 if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k))||o.version!==1)return fail();
 const id=validJobId(o.id),workerId=validJobId(o.workerId);
 if(o.prefix!=="sklubot_"+id.replace(/-/g,"")||typeof o.revision!=="number"||!Number.isSafeInteger(o.revision)||o.revision<1||o.revision>100)return fail();
 if(typeof o.width!=="number"||typeof o.height!=="number"||!Number.isInteger(o.width)||!Number.isInteger(o.height)||o.width<512||o.height<512||o.width>1536||o.height>1536||o.width%64||o.height%64||o.width*o.height>1572864)return fail();
 const phase=o.phase as CreativeJobPhase;
 if(!["prepared","submitting","submitted","submission-unknown","cancel-requested","cancel-dispatched","cancel-unknown","failed","output-verified"].includes(phase))return fail();
 const outputDigest=o.outputDigest===null?null:hash(o.outputDigest);
 if((phase==="output-verified")!==(outputDigest!==null))return fail();
 return {version:1,id,workerId,revision:o.revision,phase,prefix:o.prefix,width:o.width,height:o.height,sceneDigest:hash(o.sceneDigest),checkpointDigest:hash(o.checkpointDigest),workflowDigest:hash(o.workflowDigest),outputDigest};
}
export const workflowHash=(prompt:unknown)=>createHash("sha256").update(JSON.stringify(prompt)).digest("hex");
export function prepareCreativeJob(input:unknown,approved:ApprovedCheckpoint,workerId:string,id=randomUUID()){
 validJobId(id);validJobId(workerId);
 const workflow=buildComfyTextWorkflow(input,approved,id.replace(/-/g,""));
 const state:CreativeJob=parseCreativeJob({version:1,id,workerId,revision:1,phase:"prepared",prefix:workflow.prefix,width:workflow.width,height:workflow.height,sceneDigest:workflow.sceneDigest,checkpointDigest:workflow.checkpointDigest,workflowDigest:workflowHash(workflow.prompt),outputDigest:null});
 return {state,workflow};
}
const transitions:Record<CreativeJobPhase,readonly CreativeJobPhase[]>={
 prepared:["submitting"],submitting:["submitted","submission-unknown"],submitted:["cancel-requested","failed","output-verified"],
 "submission-unknown":["submitted","failed","output-verified","cancel-requested"],"cancel-requested":["cancel-dispatched","cancel-unknown","failed","output-verified"],"cancel-dispatched":["failed","output-verified"],
 "cancel-unknown":["failed","output-verified"],failed:[],"output-verified":[]
};
export function transitionCreativeJob(raw:CreativeJob,expected:number,phase:CreativeJobPhase,outputDigest:string|null=null){
 const current=parseCreativeJob(raw);
 if(current.revision!==expected||!transitions[current.phase].includes(phase))throw new Error("Job changed or transition refused");
 return parseCreativeJob({...current,revision:current.revision+1,phase,outputDigest});
}
export function recoverCreativeJob(raw:CreativeJob){
 const s=parseCreativeJob(raw);
 return s.phase==="submitting"?transitionCreativeJob(s,s.revision,"submission-unknown"):s.phase==="cancel-requested"?transitionCreativeJob(s,s.revision,"cancel-unknown"):s;
}
