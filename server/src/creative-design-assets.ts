import sharp from "sharp";
import {createHash} from "node:crypto";
import {inspectCreativeImage,IMAGE_INSPECTION_LIMITS} from "./creative-image-inspection.js";
import {parseDesignDocument,exact,id} from "./creative-design-document.js";
export type DesignPreview={id:string;sourceSha256:string;previewSha256:string;jpeg:string};
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
export async function makeDesignPreview(bytes:Buffer,refId:string,expected:string):Promise<DesignPreview>{
 const report=await inspectCreativeImage(bytes);
 if(report.sha256!==expected)throw Error("Reference changed");
 const jpeg=await sharp(bytes,{limitInputPixels:IMAGE_INSPECTION_LIMITS.pixels,failOn:"error"}).resize(480,480,{fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:72}).toBuffer();
 if(jpeg.length>45000)throw Error("Reference preview exceeds limit");
 return {id:id(refId),sourceSha256:report.sha256,previewSha256:hash(jpeg),jpeg:jpeg.toString("base64")};
}
export async function validateDesignPreviews(raw:unknown,assets:unknown):Promise<DesignPreview[]>{
 const d=parseDesignDocument(raw);
 if(!Array.isArray(assets)||assets.length>4)throw Error("Reference count limit");
 const seen=new Set<string>();let total=0;const out:DesignPreview[]=[];
 for(const a of assets){
  const o=exact(a,["id","sourceSha256","previewSha256","jpeg"]),key=id(o.id),ref=d.brief.references.find(r=>r.id===key);
  if(!ref||seen.has(key)||ref.sha256!==o.sourceSha256||typeof o.jpeg!=="string"||o.jpeg.length>60000||! /^[A-Za-z0-9+/]+={0,2}$/.test(o.jpeg))throw Error("Invalid preview binding");
  total+=o.jpeg.length;if(total>75000)throw Error("Preview source limit");
  const b=Buffer.from(o.jpeg,"base64"),p=await inspectCreativeImage(b);
  if(b.toString("base64")!==o.jpeg||p.format!=="jpeg"||p.width>480||p.height>480||p.sha256!==o.previewSha256)throw Error("Invalid JPEG preview");
  seen.add(key);out.push({id:key,sourceSha256:ref.sha256,previewSha256:p.sha256,jpeg:o.jpeg});
 }
 return out;
}
