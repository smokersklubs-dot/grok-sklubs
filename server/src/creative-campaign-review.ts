import {assessArt} from "./creative-direction.js";
type Review=ReturnType<typeof assessArt>;
const invalid=():never=>{throw new Error("Invalid creative comparison");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function digest(v:unknown){if(typeof v!=="string"||! /^[a-f0-9]{64}$/.test(v))return invalid();return v;}
export function compareCreativeCandidates(raw:unknown){
 const o=obj(raw,["briefDigest","candidates"]);
 const briefDigest=digest(o.briefDigest);
 if(!Array.isArray(o.candidates)||o.candidates.length<2||o.candidates.length>8)return invalid();
 const ids=new Set<string>(),outputs=new Set<string>();
 const candidates=Array.from(o.candidates,v=>{
  const c=obj(v,["id","briefDigest","outputDigest","review"]);
  if(typeof c.id!=="string"||! /^[a-zA-Z0-9_-]{1,48}$/.test(c.id)||ids.has(c.id)||c.briefDigest!==briefDigest)return invalid();
  const outputDigest=digest(c.outputDigest);if(outputs.has(outputDigest))return invalid();
  ids.add(c.id);outputs.add(outputDigest);
  const review:Review=assessArt(c.review);
  return {id:c.id,outputDigest,score:review.score,decision:review.decision,blockers:review.blockers,observations:review.observations};
 });
 const eligible=candidates.filter(c=>c.decision==="candidate-for-human-review"&&c.score!==null).sort((a,b)=>b.score!-a.score!);
 const best=eligible[0]?.score??null;
 return {briefDigest,candidates,shortlist:eligible.filter(c=>c.score===best).map(c=>c.id),winner:null,verified:false,notes:"Comparison of supplied reviews only; digests are descriptors, not verified bytes. Review actual outputs under the same brief, preferably blind. No automatic artistic acceptance or publication."};
}
