/** CS05: launch only the shipped local worker inside the existing per-bot desktop. */
import {readFileSync} from "node:fs";
import sharp from "sharp";
import {workspaceOf} from "./computer.js";
import {studioExec} from "./studioexec.js";
import {MAX_VISUAL_BYTES} from "./studio-visual-inspect.js";
const active=new Set<string>();
export async function prepareStudioCutout(botId:string,userId:string,bytes:Buffer,signal:AbortSignal){
 signal.throwIfAborted();
 if(active.has(botId))throw Error("A local image preparation is already running.");
 if(!bytes.length||bytes.length>MAX_VISUAL_BYTES)throw Error("Image exceeds local analysis limit");
 active.add(botId);
 try{
  const input=sharp(bytes,{limitInputPixels:24_000_000,failOn:"error",animated:false});
  const meta=await input.metadata();
  if(!["jpeg","png","webp"].includes(meta.format??"")||(meta.pages??1)>1)throw Error("Unsupported still image");
  const png=await input.rotate().resize({width:2048,height:2048,fit:"inside",withoutEnlargement:true}).toColourspace("srgb").ensureAlpha().png().toBuffer({resolveWithObject:true});
  const encoded=png.data.toString("base64");
  if(encoded.length>16_000_000)throw Error("Prepared image exceeds local worker limit");
  signal.throwIfAborted();
  const script=readFileSync(new URL("../templates/local-vision/u2netp.py",import.meta.url),"utf8");
  const r=await studioExec(botId,userId,workspaceOf(botId),["/opt/sklubot/vision-tools/bin/python","-I","-B","-c",script],90,{input:encoded,binary:true,maxBytes:20_000_000,signal});
  signal.throwIfAborted();
  if(r.code!==0||!Buffer.isBuffer(r.raw)||!r.raw.length||r.raw.length>20_000_000)throw Error("Local segmentation unavailable or failed. No external service was called.");
  const output=await sharp(r.raw,{limitInputPixels:2048*2048,failOn:"error"}).metadata();
  if(output.format!=="png"||!output.hasAlpha||output.width!==png.info.width||output.height!==png.info.height||(output.pages??1)>1)throw Error("Invalid local cutout output");
  return r.raw;
 }finally{active.delete(botId);}
}

/** Same private desktop, provisioned CPU venv and per-bot concurrency guard as segmentation. */
export async function classifyStudioImage(botId:string,userId:string,bytes:Buffer,signal:AbortSignal){
 signal.throwIfAborted();
 if(active.has(botId))throw Error("A local image preparation is already running.");
 if(!bytes.length||bytes.length>MAX_VISUAL_BYTES)throw Error("Image exceeds local analysis limit");
 active.add(botId);
 try{
  const input=sharp(bytes,{limitInputPixels:24_000_000,failOn:"error",animated:false});
  const meta=await input.metadata();
  if(!["jpeg","png","webp"].includes(meta.format??"")||(meta.pages??1)>1)throw Error("Unsupported still image");
  const png=await input.rotate().resize({width:1024,height:1024,fit:"inside",withoutEnlargement:true}).toColourspace("srgb").ensureAlpha().png().toBuffer();
  const encoded=png.toString("base64");if(encoded.length>16_000_000)throw Error("Prepared image exceeds local worker limit");
  signal.throwIfAborted();
  const script=readFileSync(new URL("../templates/local-vision/squeezenet.py",import.meta.url),"utf8");
  const r=await studioExec(botId,userId,workspaceOf(botId),["/opt/sklubot/vision-tools/bin/python","-I","-B","-c",script],90,{input:encoded,maxBytes:16_384,signal});
  signal.throwIfAborted();
  if(r.code!==0)throw Error("Local classification unavailable or failed. No external service was called.");
  const report=JSON.parse(r.stdout);
  if(report.model!=="squeezenet1.1-7"||!Array.isArray(report.candidates)||report.candidates.length!==5||new Set(report.candidates.map((v:any)=>v.index)).size!==5||report.candidates.some((v:any)=>!Number.isInteger(v.index)||v.index<0||v.index>=1000||typeof v.label!=="string"||v.label.length>200||typeof v.score!=="number"||!Number.isFinite(v.score)||v.score<0||v.score>1))throw Error("Invalid local classification output");
  return {model:"squeezenet1.1-7",method:"imagenet-1000-center-crop",candidates:report.candidates.map((v:any)=>({index:v.index,label:v.label,score:v.score})),limitations:"Closed-set guesses, not calibrated confidence, identity, OCR or object location."};
 }finally{active.delete(botId);}
}

/** CS05.6: optional relative depth through the same bounded private CPU vision runtime. */
export async function estimateStudioDepth(botId:string,userId:string,bytes:Buffer,signal:AbortSignal){
 signal.throwIfAborted();
 if(active.has(botId))throw Error("A local image preparation is already running.");
 if(!bytes.length||bytes.length>MAX_VISUAL_BYTES)throw Error("Image exceeds local analysis limit");
 active.add(botId);
 try{
  const input=sharp(bytes,{limitInputPixels:24_000_000,failOn:"error",animated:false});
  const meta=await input.metadata();
  if(!["jpeg","png","webp"].includes(meta.format??"")||(meta.pages??1)>1)throw Error("Unsupported still image");
  const png=await input.rotate().resize({width:1024,height:1024,fit:"inside",withoutEnlargement:true}).toColourspace("srgb").ensureAlpha().png().toBuffer();
  const encoded=png.toString("base64");
  if(encoded.length>16_000_000)throw Error("Prepared image exceeds local worker limit");
  signal.throwIfAborted();
  const script=readFileSync(new URL("../templates/local-vision/depth_anything.py",import.meta.url),"utf8");
  const r=await studioExec(botId,userId,workspaceOf(botId),["/opt/sklubot/vision-tools/bin/python","-I","-B","-c",script],120,{input:encoded,maxBytes:16_384,signal});
  signal.throwIfAborted();
  if(r.code!==0)throw Error("Local depth unavailable or failed. No external service was called.");
  const report=JSON.parse(r.stdout);
  if(report.model!=="depth-anything-v2-small"||report.method!=="relative-inverse-depth/1"||report.width!==16||report.height!==16||
    (report.grid!==null&&(!Array.isArray(report.grid)||report.grid.length!==256||report.grid.some((v:unknown)=>typeof v!=="number"||!Number.isFinite(v)||v<0||v>1))))
    throw Error("Invalid local depth output");
  return {model:"depth-anything-v2-small",method:"relative-inverse-depth/1",width:16,height:16,grid:report.grid,limitations:"Coarse per-image relative inverse depth, not meters or semantic segmentation."};
 }finally{active.delete(botId);}
}
