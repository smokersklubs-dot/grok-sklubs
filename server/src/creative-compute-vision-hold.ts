import {createHash} from "node:crypto";
import {selectCreativeCompute,type VisionRequest,type VisionFacts} from "./creative-compute-policy.js";

// Host-only, planning admission. No paths, media bytes, commands, or executable grant.
const SR_SHA="1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112";
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const refuse=():never=>{throw Error("creative-vision-hold-refused");};
export const VISION_HOLD_UNITS={cpu:1,ramMiB:2048,gpu:0,vramMiB:0} as const;
export type VisionInput={version:1;operation:"vision-video";sourceSha256:string;modelSha256:string;pipeline:"video-qual-v1"|"video-cfr-v1";mode:"sampled"|"preserve-cfr"};
export function canonicalVisionInput(raw:unknown):Buffer{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return refuse();
 const x=raw as Record<string,unknown>;
 if(Object.keys(x).sort().join(",")!=="mode,modelSha256,operation,pipeline,sourceSha256,version"||x.version!==1||x.operation!=="vision-video"||!sha(x.sourceSha256)||x.modelSha256!==SR_SHA||!((x.mode==="sampled"&&x.pipeline==="video-qual-v1")||(x.mode==="preserve-cfr"&&x.pipeline==="video-cfr-v1")))return refuse();
 return Buffer.from(JSON.stringify({version:1,operation:"vision-video",sourceSha256:x.sourceSha256,modelSha256:SR_SHA,pipeline:x.pipeline,mode:x.mode} satisfies VisionInput));
}
export function authorizeVisionHold(scope:{tenantId:string;projectId:string},request:VisionRequest,facts:VisionFacts,raw:unknown,now:number){
 if(scope.tenantId!==request.tenantId||scope.projectId!==request.projectId||request.operation!=="vision-video")return refuse();
 const input=canonicalVisionInput(raw),inputDigest=createHash("sha256").update(input).digest("hex");
 if(inputDigest!==request.inputDigest)return refuse();
 const decision=selectCreativeCompute(request,facts,now);
 // Registry and broker currently support no executable vision GPU. A held CPU
 // candidate is NOT a lease or authorization to execute, nor a worker assignment.
 if(decision.status!=="candidate"||decision.engine!=="vision-cpu"||!decision.workerId||decision.executionAuthorized!==false)return refuse();
 return {key:request.grantId,inputDigest,input,units:VISION_HOLD_UNITS};
}
