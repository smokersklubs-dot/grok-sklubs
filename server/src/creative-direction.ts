// Original, public-practice art direction workflow; not a model's internal reasoning or weights.
export const creativePurposes=["photography","illustration","branding","graphic-design","ui-ux","3d-render","video","diagram"] as const;
export type CreativePurpose=typeof creativePurposes[number];
export type ArtBrief={purpose:CreativePurpose;objective:string;audience:string;subject:string;concept:string;composition:string;lighting:string;materials:string;palette:string;typography:string;exactCopy:string[];preserve:string[];avoid:string[];aspect:string;quality:"draft"|"premium"};
const invalid=():never=>{throw new Error("Invalid art direction brief");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function str(v:unknown,max=500,required=true){if(typeof v!=="string"||v.length>max||required&&!v.trim())return invalid();return v;}
function list(v:unknown,max=12){if(!Array.isArray(v)||v.length>max)return invalid();return Array.from(v,x=>str(x,300));}
export function parseArtBrief(raw:unknown):ArtBrief{
 const keys=["purpose","objective","audience","subject","concept","composition","lighting","materials","palette","typography","exactCopy","preserve","avoid","aspect","quality"];
 const o=exact(raw,keys);
 if(!creativePurposes.includes(o.purpose as CreativePurpose)||!["1:1","4:5","3:2","2:3","16:9","9:16","custom"].includes(o.aspect as string)||o.quality!=="draft"&&o.quality!=="premium")return invalid();
 return {purpose:o.purpose as CreativePurpose,objective:str(o.objective),audience:str(o.audience),subject:str(o.subject,1000),concept:str(o.concept),composition:str(o.composition,1000),lighting:str(o.lighting),materials:str(o.materials),palette:str(o.palette),typography:str(o.typography,500,false),exactCopy:list(o.exactCopy),preserve:list(o.preserve),avoid:list(o.avoid),aspect:o.aspect as string,quality:o.quality};
}
export function directArt(raw:unknown){
 const b=parseArtBrief(raw);
 const medium=b.purpose==="ui-ux"?"editable-interface":b.purpose==="3d-render"?"true-3d":b.purpose==="video"?"video-production":b.purpose==="diagram"?"structured-vector":b.purpose==="branding"||b.purpose==="graphic-design"?"editable-design-with-optional-generated-imagery":"image-generation";
 const prompt=[["Objective",b.objective],["Audience",b.audience],["Subject",b.subject],["Concept",b.concept],["Composition",b.composition],["Lighting",b.lighting],["Materials",b.materials],["Palette",b.palette],["Typography",b.typography],["Exact text (verbatim)",JSON.stringify(b.exactCopy)],["Preserve",b.preserve.join("; ")],["Avoid",b.avoid.join("; ")],["Aspect",b.aspect]].filter(([,v])=>v).map(([k,v])=>k+": "+v).join("\n");
 return {brief:b,medium,prompt,rendered:false,approved:false,qualityIntent:b.quality,reviewRequired:true,notes:["Prefer concrete visual descriptions over quality buzzwords.","Use an editable design or real 3D engine when source editability is required.","Never silently substitute primitive vector shapes for premium imagery.","Inspect actual outputs; repair targeted defects, preserve approved elements."]};
}
export const reviewAxes=["brief","composition","originality","light-material","typography","fidelity","technical"] as const;
export type ReviewAxis=typeof reviewAxes[number];
export function assessArt(raw:unknown){
 const o=exact(raw,["observations","blockers"]);
 if(!Array.isArray(o.observations)||o.observations.length!==reviewAxes.length)return invalid();
 const seen=new Set<string>();
 const observations=o.observations.map(v=>{const r=exact(v,["axis","score","evidence","correction"]);
 if(!reviewAxes.includes(r.axis as ReviewAxis)||seen.has(r.axis as string))return invalid();
 seen.add(r.axis as string);
 if(r.score!==null&&(typeof r.score!=="number"||!Number.isInteger(r.score)||r.score<0||r.score>10))return invalid();
 return {axis:r.axis as ReviewAxis,score:r.score as number|null,evidence:str(r.evidence,600),correction:str(r.correction,600,false)};});
 const blockers=list(o.blockers,20);
 const missing=observations.some(x=>x.score===null);
 const score=missing?null:Math.round(observations.reduce((s,x)=>s+x.score!,0)/observations.length*10);
 const ready=!missing&&!blockers.length&&score!==null&&score>=85&&observations.every(x=>x.score!>=7);
 return {observations,blockers,score,decision:ready?"candidate-for-human-review":"revise-or-inspect",verified:false,notes:"Scores are supplied observations, not independently measured image quality or final approval."};
}
