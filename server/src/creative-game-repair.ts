import {createHash} from "node:crypto";
export const repairTargets=["rules.mjs","world.mjs","simulation.mjs","godot3d.mjs","combat.mjs","cinematic.mjs","project-bridge.mjs","studio-save.mjs"] as const;
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
type CandidateEdit={path:string;beforeSha256:string;content:string};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error("Invalid repair proposal");return v as Record<string,unknown>;}
/** Read actual explicitly selected private source bytes before accepting a model-authored candidate; never execute or apply. */
export function prepareGameRepairCandidate(raw:unknown,readSelected:(path:string)=>Buffer){
 const o=exact(raw,["edits"]);if(!Array.isArray(o.edits)||o.edits.length<1||o.edits.length>8)throw Error("Invalid edit count");
 const seen=new Set<string>(),edits:CandidateEdit[]=[];
 for(const rawEdit of o.edits){const e=exact(rawEdit,["path","source","beforeSha256","content"]);
  if(typeof e.path!=="string"||!repairTargets.includes(e.path as typeof repairTargets[number])||seen.has(e.path)||typeof e.source!=="string"||e.source.length>500||!e.source.endsWith("/"+e.path)&&e.source!==e.path||typeof e.beforeSha256!=="string"||!/^[a-f0-9]{64}$/.test(e.beforeSha256)||typeof e.content!=="string"||Buffer.byteLength(e.content)>200000)throw Error("Invalid edit");
  const original=readSelected(e.source);if(!Buffer.isBuffer(original)||original.length>200000||hash(original)!==e.beforeSha256||Buffer.from(original.toString("utf8"),"utf8").compare(original)!==0||original.toString("utf8")===e.content)throw Error("Source changed or no edit");
  seen.add(e.path);edits.push({path:e.path,beforeSha256:e.beforeSha256,content:e.content});
 }
 const proposal={edits};return {proposal,sha256:hash(Buffer.from(JSON.stringify(proposal))),executed:false,applied:false,requiresOperatorIsolation:true};
}
