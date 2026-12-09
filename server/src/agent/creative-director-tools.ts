import sharp from "sharp";
import {createHash} from "node:crypto";
import {directorEnabled,directorStore,type DirectorScope} from "../creative-director-store.js";
import {startDirector,recordDirectorReview,recordDirectorPreference,nextCreativeDecision,recordRepairProposal} from "../creative-director.js";
import {inspectCreativeImage,IMAGE_INSPECTION_LIMITS} from "../creative-image-inspection.js";
import {readCreativeImage} from "./creative-inspection-tools.js";
import {RateWindow} from "../hardening.js";
import {bots} from "../store.js";
import {shares} from "../workspaces.js";
import type {BuiltinTool,ToolContext,ToolOutput} from "./tools.js";
const rate=new RateWindow(8,60000),active=new Set<string>();
const ops=["create","list","read","review","preference","propose-repair","delete"] as const;
const record=(v:unknown,keys:string[])=>{
 if(!v||typeof v!=="object"||Array.isArray(v))throw Error("Invalid arguments");
 const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))throw Error("Invalid arguments");return o;
};
function scope(c:ToolContext):DirectorScope{
 if(!directorEnabled()||c.signal.aborted||c.origin==="member"||c.origin==="api"||shares.of(c.bot.id)||c.bot.userId!==c.user.id||bots.byId(c.bot.id)?.userId!==c.user.id||bots.byId(c.bot.id)?.generation!==c.bot.generation)throw Error("Unavailable");
 return {userId:c.user.id,botId:c.bot.id,generation:c.bot.generation,thread:c.thread??0};
}
async function bounded(c:ToolContext,work:(s:DirectorScope)=>Promise<ToolOutput>):Promise<ToolOutput>{
 let s:DirectorScope;try{s=scope(c);}catch{return {content:"Creative director is unavailable or not enabled.",isError:true};}
 if(active.has(c.user.id)||active.size>=2||rate.over(c.user.id))return {content:"Creative director busy or rate limited.",isError:true};
 active.add(c.user.id);try{return await work(s);}catch{return {content:"Creative operation refused. Check the project scope, current revision, source digest, consent and input limits.",isError:true};}finally{active.delete(c.user.id);}
}
const digest=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
function selected(c:ToolContext,path:unknown,expected:unknown){
 const bytes=readCreativeImage(c,path);if(typeof expected!=="string"||digest(bytes)!==expected)throw Error("Source changed");return bytes;
}
export function creativeDirectorTools():BuiltinTool[]{
 if(!directorEnabled())return [];
 return [
 {spec:{name:"creative_director_project",description:"Opt-in private, thread-scoped creative decision journal. Each operation requires owner approval. create: payload {scene,maxRepairs,references:[{id,image}]} with verified reference hashes in scene; list: {}; read: {id}; review: {id,expectedRevision,image,expectedDigest,review:{observations,blockers}}; preference: {id,expectedRevision,text} only from explicit owner feedback; propose-repair: {id,expectedRevision}; delete: {id,expectedRevision}. Review records supplied observations against the actual selected output's hash, not independently verified aesthetics. No generation, paid calls, automatic memory learning, acceptance or publication.",inputSchema:{type:"object",properties:{operation:{type:"string",enum:ops},payload:{type:"object"}},required:["operation","payload"],additionalProperties:false}},
 activity:"saving",group:"images",audited:true,label:"Managing private creative decisions",
 gate:()=>({key:"creative_director_project",title:"Allow {bot} to access or change this private creative project?",reason:"Access or update the selected private creative journal",source:"Creative Studio",vars:{},note:"Project data stays in this bot/thread journal, not a shared creative memory. Tool arguments and results may enter the active conversation/model.",strict:true,once:true}),
 async run(a,c){return bounded(c,async s=>{
  record(a,["operation","payload"]);
  const op=a.operation;
  if(op==="list"){record(a.payload,[]);return {content:JSON.stringify(directorStore.list(s)),summary:"Private project identifiers"};}
  if(op==="create"){
   const p=record(a.payload,["scene","maxRepairs","references"]),state=startDirector(p.scene,p.maxRepairs);
   if(!Array.isArray(p.references)||p.references.length!==state.scene.references.length)throw Error("Reference mapping required");
   const seen=new Set<string>();
   for(const v of p.references){
    const ref=record(v,["id","image"]),lock=state.scene.references.find(x=>x.id===ref.id);
    if(!lock||seen.has(lock.id))throw Error("Invalid reference mapping");
    seen.add(lock.id);await inspectCreativeImage(selected(c,ref.image,lock.sha256));
   }
   scope(c);const saved=directorStore.create(s,state);
   return {content:JSON.stringify({id:saved.id,revision:saved.state.revision,referenceHashesChecked:true,decision:nextCreativeDecision(saved.state)}),summary:"Private journal created"};
  }
  if(op==="read"){const p=record(a.payload,["id"]),r=directorStore.read(s,p.id);return {content:JSON.stringify({...r,decision:nextCreativeDecision(r.state)}),summary:"Private project read",outside:true};}
  if(op==="delete"){const p=record(a.payload,["id","expectedRevision"]);return {content:JSON.stringify(directorStore.remove(s,p.id,p.expectedRevision)),summary:"Live project journal removed"};}
  if(op==="review"){
   const p=record(a.payload,["id","expectedRevision","image","expectedDigest","review"]);
   directorStore.read(s,p.id);
   const report=await inspectCreativeImage(selected(c,p.image,p.expectedDigest));scope(c);
   const saved=directorStore.update(s,p.id,p.expectedRevision,old=>recordDirectorReview(old,p.expectedRevision,report,p.review));
   return {content:JSON.stringify({id:saved.id,revision:saved.state.revision,technical:report,decision:nextCreativeDecision(saved.state)}),summary:"Review linked to decoded image; aesthetic observations not verified"};
  }
  if(op==="preference"){
   const p=record(a.payload,["id","expectedRevision","text"]);
   const saved=directorStore.update(s,p.id,p.expectedRevision,old=>recordDirectorPreference(old,p.expectedRevision,p.text));
   return {content:JSON.stringify({id:saved.id,revision:saved.state.revision,preferenceRecorded:true}),summary:"Project preference recorded"};
  }
  if(op==="propose-repair"){
   const p=record(a.payload,["id","expectedRevision"]);
   const saved=directorStore.update(s,p.id,p.expectedRevision,old=>recordRepairProposal(old,p.expectedRevision));
   return {content:JSON.stringify({id:saved.id,revision:saved.state.revision,proposal:saved.state.events.at(-1),decision:nextCreativeDecision(saved.state),executed:false}),summary:"Repair proposed only"};
  }
  throw Error("Unknown operation");
 });}},
 {spec:{name:"creative_director_view_image",description:"With explicit user approval, return a bounded visual preview of one selected private image to the ACTIVE model in this conversation. The active model may be hosted externally. No separate image service call. Inspect first, provide expected SHA-256; preview may be downscaled and is not suitable for tiny text or pixel-level checks. Never claim a visual review if the active model cannot see images.",inputSchema:{type:"object",properties:{image:{type:"string"},expectedDigest:{type:"string"}},required:["image","expectedDigest"],additionalProperties:false}},
 activity:"reading",group:"images",audited:true,label:"Viewing selected image with active model",
 gate:()=>({key:"creative_director_view_image",title:"Allow {bot} to send the selected image preview to the active model?",reason:"Inspect one selected image using the active model's visual capability",source:"Creative Studio",vars:{},note:"The model may be externally hosted. No separate provider is contacted by this tool. Do not approve private images unless this transfer is intended.",strict:true,once:true}),
 async run(a,c){return bounded(c,async()=>{
  record(a,["image","expectedDigest"]);const bytes=selected(c,a.image,a.expectedDigest),report=await inspectCreativeImage(bytes);
  const preview=await sharp(bytes,{limitInputPixels:IMAGE_INSPECTION_LIMITS.pixels,failOn:"error"}).resize(1024,1024,{fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:85}).toBuffer();
  if(preview.length>2_000_000)throw Error("Preview size limit");scope(c);
  return {content:[{type:"text",text:JSON.stringify({sourceSha256:report.sha256,width:report.width,height:report.height,preview:"JPEG up to 1024 px; alpha flattened on white",artisticQualityVerified:false})},{type:"image",mediaType:"image/jpeg",data:preview.toString("base64")}],summary:"Visual preview provided to active model",outside:true};
 });}}
 ];
}
