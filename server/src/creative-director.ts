import {parseMasterScene,sceneDigest,type MasterScene} from "./creative-image-workflow.js";
import {assessArt,type ReviewAxis} from "./creative-direction.js";
export type ImageProof={sha256:string;width:number;height:number;format:string};
export type DirectorReview=ReturnType<typeof assessArt>;
export type DirectorEvent={kind:"review";output:ImageProof;review:DirectorReview}|{kind:"repair";outputDigest:string;changes:string[];preserve:string[];axis:ReviewAxis}|{kind:"preference";text:string};
export type DirectorState={version:1;revision:number;scene:MasterScene;maxRepairs:number;events:DirectorEvent[]};
const invalid=():never=>{throw new Error("Invalid creative director request");};
const text=(v:unknown,max:number)=>{if(typeof v!=="string"||!v.trim()||v.length>max)return invalid();return v;};
const proof=(p:ImageProof)=>{if(!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isSafeInteger(p.width)||!Number.isSafeInteger(p.height)||p.width<1||p.height<1||p.width*p.height>4194304||!["png","jpeg","webp"].includes(p.format))return invalid();return {sha256:p.sha256,width:p.width,height:p.height,format:p.format};};
export function startDirector(scene:unknown,maxRepairs:unknown):DirectorState{
 if(typeof maxRepairs!=="number"||!Number.isInteger(maxRepairs)||maxRepairs<0||maxRepairs>3)return invalid();
 return {version:1,revision:1,scene:parseMasterScene(scene),maxRepairs,events:[]};
}
function current(s:DirectorState,expected:unknown){if(s.revision!==expected)throw new Error("Creative project changed");if(s.events.length>=40)throw new Error("Creative decision limit");}
function append(s:DirectorState,event:DirectorEvent):DirectorState{return {...s,revision:s.revision+1,events:[...s.events,event]};}
export function recordDirectorReview(s:DirectorState,expected:unknown,output:ImageProof,raw:unknown){
 current(s,expected);const p=proof(output);
 // Permit completion of the latest incomplete review; retain history. Never reset a repair budget.
 const previous=s.events.filter((e):e is Extract<DirectorEvent,{kind:"review"}>=>e.kind==="review");
 const prior=previous.find(e=>e.output.sha256===p.sha256);
 if(prior&&(previous.at(-1)?.output.sha256!==p.sha256||!previous.at(-1)?.review.observations.some(o=>o.score===null)))throw new Error("Candidate already reviewed");
 return append(s,{kind:"review",output:p,review:assessArt(raw)});
}
export function recordDirectorPreference(s:DirectorState,expected:unknown,preference:unknown){
 current(s,expected);const value=text(preference,300);
 if(s.events.filter(e=>e.kind==="preference").length>=10)throw new Error("Preference limit");
 return append(s,{kind:"preference",text:value});
}
export function nextCreativeDecision(s:DirectorState){
 const reviews=s.events.filter((e):e is Extract<DirectorEvent,{kind:"review"}>=>e.kind==="review"),latest=reviews.at(-1);
 const repairs=s.events.filter(e=>e.kind==="repair");
 const remaining=s.maxRepairs-repairs.length;
 const base={revision:s.revision,sceneDigest:sceneDigest(s.scene),remainingRepairs:remaining,executionAuthorized:false,artisticQualityVerified:false};
 if(!latest)return {...base,state:"await-image-review" as const};
 if(latest.review.observations.some(o=>o.score===null))return {...base,state:"inspect-missing-criteria" as const};
 if(latest.review.decision==="candidate-for-human-review")return {...base,state:"await-human-review" as const};
 if(repairs.some(e=>e.kind==="repair"&&e.outputDigest===latest.output.sha256))return {...base,state:"await-new-candidate" as const};
 if(remaining<=0)return {...base,state:"repair-limit-reached" as const};
 // Blockers require human interpretation, never guess a repair for a rights/privacy issue.
 if(latest.review.blockers.length)return {...base,state:"resolve-blockers" as const,blockers:latest.review.blockers};
 const sorted=[...latest.review.observations].filter(o=>o.correction.trim()).sort((a,b)=>a.score!-b.score!);
 if(!sorted.length)return {...base,state:"request-specific-correction" as const};
 const prior=[...reviews].reverse().find(e=>e.output.sha256!==latest.output.sha256);
 if(prior&&prior.review.score!==null&&latest.review.score!==null&&latest.review.score<=prior.review.score)return {...base,state:"no-improvement-review" as const};
 const target=sorted[0];
 return {...base,state:"propose-repair" as const,outputDigest:latest.output.sha256,axis:target.axis,changes:[target.correction],preserve:[...new Set([...s.scene.locked,...s.scene.brief.preserve,...s.scene.references.flatMap(r=>r.preserve)])]};
}
export function recordRepairProposal(s:DirectorState,expected:unknown){
 current(s,expected);const d=nextCreativeDecision(s);
 if(d.state!=="propose-repair")throw new Error("Repair not eligible");
 return append(s,{kind:"repair",outputDigest:d.outputDigest,axis:d.axis,changes:d.changes,preserve:d.preserve});
}
