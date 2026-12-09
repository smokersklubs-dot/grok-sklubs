import {createHash} from "node:crypto";
import {composeMaskedEdit,enlargeCreativeImage} from "../creative-mask.js";
import {readCreativeImage} from "./creative-inspection-tools.js";
import {RateWindow} from "../hardening.js";
import {storeBytes,botPathOf,checkLibraryUpload} from "../computer.js";
import {bots,rows} from "../store.js";
import type {BuiltinTool,ToolContext} from "./tools.js";
const rate=new RateWindow(6,60_000),active=new Set<string>();
const ref={type:"string",description:"Explicitly selected image in this bot's private library."};
const digest={type:"string",pattern:"^[a-f0-9]{64}$",description:"Expected SHA-256 from inspection of the selected source."};
function source(c:ToolContext,path:unknown,expected:unknown){
 const b=readCreativeImage(c,path);
 if(typeof expected!=="string"||createHash("sha256").update(b).digest("hex")!==expected)throw new Error("Source changed; inspect it again.");
 return b;
}
async function run(c:ToolContext,work:()=>Promise<{png:Buffer;report:object}>,kind:"masked-edit"|"enlargement"){
 if(c.bot.userId!==c.user.id||c.signal.aborted||active.has(c.user.id)||active.size>=2||rate.over(c.user.id))return {content:"Creative image operation unavailable or busy.",isError:true};
 active.add(c.user.id);
 try{
  const result=await work();
  if(c.signal.aborted||bots.byId(c.bot.id)?.userId!==c.user.id)return {content:"Cancelled or access changed before saving.",isError:true};
  const report=Buffer.from(JSON.stringify({...result.report,operation:kind,derived:true,provenanceNote:"Originals are unchanged. The new derivative does not inherit original cryptographic content credentials or metadata; source hashes record lineage, not verified authorship."},null,2));
  checkLibraryUpload(c.bot.id,result.png.length+report.length,true);
  const image=storeBytes(c.bot.id,"images","creative-"+kind+".png",result.png);
  const evidence=storeBytes(c.bot.id,"images","creative-"+kind+"-report.json",report);
  rows.append(c.bot,{kind:"message",role:"assistant",text:kind==="masked-edit"?"Local masked composite — protected decoded pixels verified. Original files unchanged.":"Local Lanczos enlargement — not generative upscaling. Original file unchanged.",attachments:[image,evidence]},c.thread||0);
  bots.bumpUnread(c.bot.id);
  return {content:JSON.stringify({output:botPathOf(image.path),reportFile:botPathOf(evidence.path),...result.report,paidProvider:false}),summary:"Derived image and verification report saved"};
 }catch{return {content:"Operation failed. Check source hashes, mask, dimensions and storage. A partial saved file may remain after a storage failure.",isError:true};}finally{active.delete(c.user.id);}
}
export const creativeMaskTools:BuiltinTool[]=[
 {spec:{name:"creative_image_mask_compose",description:"For an explicitly requested localized correction, combine an original, an already-rendered candidate and a same-size binary PNG mask (white editable, black protected). Inspect sources first and supply their exact SHA-256. Saves a new private PNG and technical report; never overwrites originals. This is pixel compositing, NOT generative inpainting. Original provenance credentials remain in original files, not transferred to the derivative.",inputSchema:{type:"object",properties:{original:ref,originalSha256:digest,candidate:ref,candidateSha256:digest,mask:ref,maskSha256:digest},required:["original","originalSha256","candidate","candidateSha256","mask","maskSha256"],additionalProperties:false}},activity:"saving",group:"images",label:"Compositing a protected image edit",sensitive:true,audited:true,
 async run(a,c){return run(c,()=>composeMaskedEdit(source(c,a.original,a.originalSha256),source(c,a.candidate,a.candidateSha256),source(c,a.mask,a.maskSha256)),"masked-edit");}},
 {spec:{name:"creative_image_enlarge",description:"Enlarge a selected image using local Lanczos interpolation, not an AI super-resolution model. Inspect original first and provide exact SHA-256. Saves a new PNG and lineage report without overwriting original. Output max 4,194,304 pixels.",inputSchema:{type:"object",properties:{original:ref,originalSha256:digest,scale:{type:"integer",enum:[2,3,4]}},required:["original","originalSha256","scale"],additionalProperties:false}},activity:"saving",group:"images",label:"Enlarging a local image",sensitive:true,audited:true,
 async run(a,c){return run(c,()=>enlargeCreativeImage(source(c,a.original,a.originalSha256),a.scale),"enlargement");}}
];
