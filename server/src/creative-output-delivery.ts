import {createHash} from "node:crypto";
import {closeSync,readSync} from "node:fs";
import {q} from "./db.js";
import {bots,rows} from "./store.js";
import {attachmentAt,openLibraryFile,storeExactBytes,checkLibraryUpload} from "./computer.js";
import {shares} from "./workspaces.js";
import {creativeJobStore,type CreativeJobScope} from "./creative-job-store.js";
import {prepareCreativeOutput} from "./creative-output.js";
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
type Receipt={job_id:string;output_digest:string;row_seq:number;image_path:string;report_path:string};
const active=new Set<string>();
function existingFile(botId:string,name:string,expected:Buffer){
 const path="images/"+name,att=attachmentAt(botId,path);
 if(!att)return null;
 const {fd,size}=openLibraryFile(botId,path);
 try{
  if(size!==expected.length)throw Error("Existing output differs");
  const actual=Buffer.alloc(size);let offset=0;
  while(offset<size){const n=readSync(fd,actual,offset,size-offset,offset);if(!n)throw Error("Incomplete output");offset+=n;}
  if(readSync(fd,Buffer.alloc(1),0,1,size)!==0||!actual.equals(expected))throw Error("Existing output differs");
  return att;
 }finally{closeSync(fd);}
}
function keepFile(botId:string,name:string,bytes:Buffer){
 const existing=existingFile(botId,name,bytes);if(existing)return existing;
 const created=storeExactBytes(botId,"images/"+name,bytes);
 if(created.path!=="images/"+name)throw Error("Output name collision; operator reconciliation required");
 const checked=existingFile(botId,name,bytes);if(!checked)throw Error("Output not saved");
 return checked;
}
/** Trusted host only. Caller must separately authorize delivery to this exact private thread.
 * Files and chat receipt are not one filesystem/database transaction. Partial files can remain.
 * The chat row and receipt are committed together through rows.append(onStored).
 */
export async function deliverCreativeOutput(scope:CreativeJobScope,id:string,bytes:Buffer,signal:AbortSignal){
 if(active.has(id)||active.size>=2)throw Error("Creative delivery busy");
 active.add(id);
 try{
  signal.throwIfAborted();
  const assertPrivateScope=()=>{
   const bot=bots.byId(scope.botId);
   if(!bot||bot.userId!==scope.userId||bot.generation!==scope.generation||shares.of(bot.id))throw Error("Creative delivery scope changed or shared");
   if(scope.thread!==0&&!rows.get(bot.id,bot.generation,scope.thread))throw Error("Creative delivery thread unavailable");
   return bot;
  };
  assertPrivateScope();
  const job=creativeJobStore.read(scope,id);
  const output=await prepareCreativeOutput(job,bytes);
  signal.throwIfAborted();
  const current=()=>{assertPrivateScope();const j=creativeJobStore.read(scope,id);if(j.revision!==job.revision||j.outputDigest!==job.outputDigest)throw Error("Creative output changed");return j;};
  current();
  const receipt=()=>q.get<Receipt>("SELECT job_id,output_digest,row_seq,image_path,report_path FROM creative_deliveries WHERE job_id=?",id);
  const replay=(r:Receipt)=>{
   current();
   if(r.output_digest!==output.manifest.outputDigest||r.image_path!=="images/"+output.imageName||r.report_path!=="images/"+output.metadataName)throw Error("Delivery receipt mismatch");
   if(!existingFile(scope.botId,output.imageName,output.image)||!existingFile(scope.botId,output.metadataName,output.metadata))throw Error("Delivered file unavailable");
   const row=rows.get(scope.botId,scope.generation,r.row_seq);
   if(!row|| (row.thread??0)!==scope.thread||row.body.kind!=="message"||!row.body.attachments?.some(a=>a.path===r.image_path)||!row.body.attachments?.some(a=>a.path===r.report_path))throw Error("Delivery row unavailable");
   return {delivered:true as const,replayed:true,rowSeq:r.row_seq,outputDigest:r.output_digest};
  };
  const old=receipt();if(old)return replay(old);
  const imageExists=existingFile(scope.botId,output.imageName,output.image);
  const reportExists=existingFile(scope.botId,output.metadataName,output.metadata);
  checkLibraryUpload(scope.botId,(imageExists?0:output.image.length)+(reportExists?0:output.metadata.length),true);
  const image=keepFile(scope.botId,output.imageName,output.image),report=keepFile(scope.botId,output.metadataName,output.metadata);
  signal.throwIfAborted();current();
  const bot=assertPrivateScope();
  try{
   const row=rows.append(bot,{kind:"message",role:"assistant",text:"AI-generated image — original worker bytes and technical lineage report. Artistic review is still required.",attachments:[image,report]},scope.thread,seq=>{
    current();
    q.run("INSERT INTO creative_deliveries(job_id,output_digest,row_seq,image_path,report_path,created_at) VALUES(?,?,?,?,?,?)",id,hash(output.image),seq,image.path,report.path,Date.now());
   });
   if(scope.thread===0)bots.bumpUnread(bot.id);
   return {delivered:true as const,replayed:false,rowSeq:row.seq,outputDigest:output.manifest.outputDigest};
  }catch(e){const committed=receipt();if(committed)return replay(committed);throw e;}
 }finally{active.delete(id);}
}
