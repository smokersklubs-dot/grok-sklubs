import {closeSync,readSync} from "node:fs";
import {attachmentAt,openLibraryFile,isInlineImage} from "../computer.js";
import {inspectCreativeImage,compareOutsideRegion,IMAGE_INSPECTION_LIMITS} from "../creative-image-inspection.js";
import {RateWindow} from "../hardening.js";
import type {BuiltinTool,ToolContext} from "./tools.js";
const rate=new RateWindow(8,60_000),active=new Set<string>();
export function readCreativeImage(c:ToolContext,ref:unknown){
 if(typeof ref!=="string"||!ref.trim()||ref.length>1000)throw new Error("Invalid image reference");
 const rel=ref.trim().replace(/^(~|\/root)\/files\//,"").replace(/^\.\//,"");
 const att=attachmentAt(c.bot.id,rel);
 if(!att||!isInlineImage(att.mime)||att.size>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Image unavailable");
 const {fd,size}=openLibraryFile(c.bot.id,att.path);
 try{
  if(size<=0||size>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Image byte limit");
  const bytes=Buffer.alloc(size);let offset=0;
  while(offset<size){const n=readSync(fd,bytes,offset,size-offset,offset);if(!n)throw new Error("File changed during read");offset+=n;}
  if(readSync(fd,Buffer.alloc(1),0,1,size)!==0)throw new Error("File changed during read");
  return bytes;
 }finally{closeSync(fd);}
}
async function run(c:ToolContext,work:()=>Promise<unknown>){
 if(c.bot.userId!==c.user.id||c.signal.aborted||active.has(c.user.id)||active.size>=2||rate.over(c.user.id))return {content:"Image inspection unavailable or busy.",isError:true};
 active.add(c.user.id);
 try{const result=await work();if(c.signal.aborted)return {content:"Inspection cancelled.",isError:true};return {content:JSON.stringify(result),summary:"Technical pixel inspection; artistic quality not certified"};}catch{return {content:"Image inspection failed. Verify the selected files, format, dimensions and region.",isError:true};}finally{active.delete(c.user.id);}
}
const ref={type:"string",description:"Image path in the current bot's authorized library; use a user-selected project asset only."};
export const creativeInspectionTools:BuiltinTool[]=[
 {spec:{name:"creative_image_inspect",description:"Inspect a selected image's actual decoded pixels, file format, dimensions, digest and basic alpha/tonal counts locally. Returns only technical statistics, not an aesthetic judgement. Use only a user-requested project asset. No upload or external image analysis.",inputSchema:{type:"object",properties:{image:ref},required:["image"],additionalProperties:false}},activity:"reading",group:"images",label:"Inspecting image pixels",sensitive:true,
 async run(a,c){return run(c,async()=>inspectCreativeImage(readCreativeImage(c,a.image)));}},
 {spec:{name:"creative_image_compare_region",description:"Compare two explicitly selected images of the same dimensions, checking exact decoded RGBA differences inside and outside one pixel-coordinate rectangle. Useful for targeted edit fidelity; not proof of semantic identity or artistic quality. No external service. Use PNG for exact equality tests.",inputSchema:{type:"object",properties:{before:ref,after:ref,region:{type:"object",properties:{x:{type:"integer"},y:{type:"integer"},width:{type:"integer"},height:{type:"integer"}},required:["x","y","width","height"],additionalProperties:false}},required:["before","after","region"],additionalProperties:false}},activity:"reading",group:"images",label:"Checking image edit fidelity",sensitive:true,
 async run(a,c){return run(c,async()=>compareOutsideRegion(readCreativeImage(c,a.before),readCreativeImage(c,a.after),a.region));}}
];
