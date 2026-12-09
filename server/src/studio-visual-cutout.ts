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
