import {createHash} from "node:crypto";
import {closeSync,readFileSync} from "node:fs";
import {q} from "./db.js";
import {bots,rows} from "./store.js";
import {attachmentAt,openLibraryFile,storeBytes,checkLibraryUpload} from "./computer.js";
import {inspectCreativeGLB} from "./creative-glb-inspect.js";
import {inspectCreativeImage} from "./creative-image-inspection.js";
import {prepareComputeBundle,type StagedBundle} from "./creative-compute-bundle.js";
import type {createCreativeQueue,QueueScope} from "./creative-compute-queue.js";

type Queue=ReturnType<typeof createCreativeQueue>;
type Job=ReturnType<Queue["read"]>;
export type DeliveryScope={userId:string;botId:string;generation:number;thread:number};
export type StagedModel={manifest:Buffer;glb:Buffer;png:Buffer};
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const isHash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const fail=():never=>{throw Error("compute-delivery-refused");};
// Deterministic scope; submission must use this identical derivation, never model-provided IDs.
export function computeConversationScope(s:DeliveryScope):QueueScope{
 if(!s.userId||!s.botId||!Number.isSafeInteger(s.generation)||s.generation<0||!Number.isSafeInteger(s.thread)||s.thread<0)return fail();
 return {tenantId:s.userId,projectId:sha(Buffer.from(JSON.stringify([s.botId,s.generation,s.thread])))};
}
export async function prepareComputeModelDelivery(job:Job,stage:StagedModel){
 if(job.state!=="succeeded"||!isHash(job.artifact)||job.engine!=="blender-cpu"||!["blender-render","blender-cloth"].includes(job.operation))return fail();
 if(!Buffer.isBuffer(stage.manifest)||stage.manifest.length<1||stage.manifest.length>65536||
 !Buffer.isBuffer(stage.glb)||stage.glb.length<28||stage.glb.length>8_000_000||
 !Buffer.isBuffer(stage.png)||stage.png.length<1||stage.png.length>20_000_000)return fail();
 // Copy before asynchronous format checks so a mutable caller cannot swap verified bytes.
 const manifest=Buffer.from(stage.manifest),glb=Buffer.from(stage.glb),png=Buffer.from(stage.png);
 if(sha(manifest)!==job.artifact)return fail();
 const m=JSON.parse(manifest.toString("utf8"));
 if(!m||m.version!==1||m.inputSha256!==job.digest||m.operation!==job.operation||!Array.isArray(m.artifacts)||m.artifacts.length!==3)return fail();
 const expected=new Map([["model.glb",glb],["preview.png",png]]);
 const seen=new Set<string>();let total=0;
 for(const a of m.artifacts){
  if(!a||Object.keys(a).sort().join(",")!=="bytes,path,sha256"||!["scene.blend","model.glb","preview.png"].includes(a.path)||seen.has(a.path)||!Number.isSafeInteger(a.bytes)||a.bytes<1||!isHash(a.sha256))return fail();
  seen.add(a.path);total+=a.bytes;if(total>64*1024*1024)return fail();
  const b=expected.get(a.path);if(b&&(b.length!==a.bytes||sha(b)!==a.sha256))return fail();
 }
 const [model,image]=await Promise.all([inspectCreativeGLB(glb),inspectCreativeImage(png)]);
 if(image.format!=="png"||image.width>512||image.height>512||model.sha256!==sha(glb)||image.sha256!==sha(png))return fail();
 // .blend remains staged, not automatically opened or attached. Other formats require separate review.
 const report=Buffer.from(JSON.stringify({version:1,jobId:job.id,operation:job.operation,inputSha256:job.digest,manifestSha256:job.artifact,modelSha256:model.sha256,imageSha256:image.sha256,triangles:model.triangles,width:image.width,height:image.height,artisticQualityVerified:false,sourceBlendDelivered:false,hardwareQualified:false},null,2)+"\n");
 return {glb,png,report};
}
type Receipt={user_id:string;bot_id:string;generation:number;thread:number;manifest_digest:string;row_seq:number};
const active=new Set<string>();
function existing(botId:string,folder:string,name:string,bytes:Buffer){
 const p=folder+"/"+name,att=attachmentAt(botId,p);if(!att)return null;
 const {fd,size}=openLibraryFile(botId,p);
 try{if(size!==bytes.length||!readFileSync(fd).equals(bytes))return fail();return att;}finally{closeSync(fd);}
}
/** Trusted host entry, disabled by default; authorize must verify the live user's delivery grant
 * and bot privacy (including sharing settings), bound to exact job, generation and thread.
 * Initial implementation supports owner-only main conversations. Staging source is host-only.
 */
type Item={folder:string;name:string;bytes:Buffer};
type PreparedDelivery={items:Item[];message:string};
type Authorize=(scope:DeliveryScope,jobId:string)=>boolean;
async function deliverComputeItems(queue:Queue,s:DeliveryScope,id:string,prepare:(job:Job)=>Promise<PreparedDelivery>,authorize:Authorize,signal:AbortSignal){
 if(process.env.CM07_DELIVERY_ENABLED!=="1"||active.has(id)||active.size>=2)return fail();
 active.add(id);
 try{
  const scope=computeConversationScope(s);
  const check=()=>{
   signal.throwIfAborted();const bot=bots.byId(s.botId);
   if(s.thread!==0||!bot||bot.userId!==s.userId||bot.generation!==s.generation||authorize(s,id)!==true)return fail();
   return bot;
  };
  check();const job=queue.read(scope,id),out=await prepare(job);
  const current=()=>{const bot=check(),j=queue.read(scope,id);if(j.state!=="succeeded"||j.artifact!==job.artifact||j.digest!==job.digest)return fail();return bot;};
  const items=out.items;
  const receipt=()=>q.get<Receipt>("SELECT user_id,bot_id,generation,thread,manifest_digest,row_seq FROM cm07_deliveries WHERE job_id=?",id);
  const replay=(r:Receipt)=>{
   current();if(r.user_id!==s.userId||r.bot_id!==s.botId||r.generation!==s.generation||r.thread!==s.thread||r.manifest_digest!==job.artifact)return fail();
   const row=rows.get(s.botId,s.generation,r.row_seq);
   if(!row||row.body.kind!=="message"||(row.thread??0)!==s.thread)return fail();
   const attachments=row.body.attachments;
   for(const f of items){const a=existing(s.botId,f.folder,f.name,f.bytes);if(!a||!attachments?.some(x=>x.path===a.path))return fail();}
   return {delivered:true as const,replayed:true,rowSeq:r.row_seq};
  };
  const bot=current(),old=receipt();if(old)return replay(old);
  const before=items.map(f=>existing(bot.id,f.folder,f.name,f.bytes));
  checkLibraryUpload(bot.id,items.reduce((sum,f,i)=>sum+(before[i]?0:f.bytes.length),0),true);
  const attachments=items.map((f,i)=>{
   current();if(before[i])return before[i]!;
   const a=storeBytes(bot.id,f.folder,f.name,f.bytes);
   if(a.path!==f.folder+"/"+f.name)return fail();
   return existing(bot.id,f.folder,f.name,f.bytes)??fail();
  });
  current();
  try{
   const row=rows.append(bot,{kind:"message",role:"assistant",text:out.message,attachments},s.thread,seq=>{
    current();q.run("INSERT INTO cm07_deliveries(job_id,user_id,bot_id,generation,thread,manifest_digest,row_seq,created_at) VALUES(?,?,?,?,?,?,?,?)",id,s.userId,s.botId,s.generation,s.thread,job.artifact!,seq,Date.now());
   });
   bots.bumpUnread(bot.id);return {delivered:true as const,replayed:false,rowSeq:row.seq};
  }catch(e){const committed=receipt();if(committed)return replay(committed);throw e;}
 }finally{active.delete(id);}
}

export function deliverComputeModel(queue:Queue,s:DeliveryScope,id:string,stage:StagedModel,authorize:Authorize,signal:AbortSignal){
 return deliverComputeItems(queue,s,id,async job=>{
  const out=await prepareComputeModelDelivery(job,stage);
  return {items:[{folder:"models",name:"cm07-"+id+".glb",bytes:out.glb},{folder:"images",name:"cm07-"+id+".png",bytes:out.png},{folder:"models",name:"cm07-"+id+".json",bytes:out.report}],message:"Modèle 3D GLB et aperçu PNG vérifiés — qualité artistique à examiner. La source Blender n’est pas encore livrée."};
 },authorize,signal);
}
// Explicit alternative delivery mode: first committed receipt fixes the attachment set.
export function deliverComputeBundle(queue:Queue,s:DeliveryScope,id:string,stage:StagedBundle,authorize:Authorize,signal:AbortSignal){
 return deliverComputeItems(queue,s,id,async job=>{
  const out=await prepareComputeBundle(job,stage);
  return {items:[{folder:"models",name:"cm07-"+id+"-sources.zip",bytes:out.zip}],message:"Projet source ZIP — intégrité des fichiers vérifiée. Télécharger et examiner avant ouverture dans Blender ou Godot. Aucune exécution automatique ni certification artistique."};
 },authorize,signal);
}
