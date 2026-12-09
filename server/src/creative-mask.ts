import sharp from "sharp";
import {createHash} from "node:crypto";
import {IMAGE_INSPECTION_LIMITS} from "./creative-image-inspection.js";
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
async function decode(bytes:Buffer,mask=false){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Image byte limit");
 const opts={limitInputPixels:IMAGE_INSPECTION_LIMITS.pixels,failOn:"error" as const};
 const m=await sharp(bytes,opts).metadata();
 if(!(mask?m.format==="png":["png","jpeg","webp"].includes(m.format??""))||!m.width||!m.height||m.width*m.height>IMAGE_INSPECTION_LIMITS.pixels||(m.pages??1)!==1||(m.orientation??1)!==1)throw new Error("Unsupported input");
 const {data,info}=await sharp(bytes,opts).toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
 if(info.channels!==4||info.width!==m.width||info.height!==m.height||data.length!==info.width*info.height*4)throw new Error("Invalid decoded input");
 return {data,width:info.width,height:info.height};
}
// Opaque grayscale mask: black protects, white replaces. Grey is rejected intentionally.
export async function composeMaskedEdit(original:Buffer,candidate:Buffer,mask:Buffer){
 const a=await decode(original),b=await decode(candidate),m=await decode(mask,true);
 if(a.width!==b.width||a.height!==b.height||a.width!==m.width||a.height!==m.height)throw new Error("Dimensions must match");
 const result=Buffer.from(a.data);let editable=0,changed=0,discarded=0;
 for(let i=0;i<result.length;i+=4){
  const v=m.data[i];if((v!==0&&v!==255)||m.data[i+1]!==v||m.data[i+2]!==v||m.data[i+3]!==255)throw new Error("Mask must be opaque binary black/white PNG");
  const differs=!a.data.subarray(i,i+4).equals(b.data.subarray(i,i+4));
  if(v===255){editable++;if(differs)changed++;b.data.copy(result,i,i,i+4);}else if(differs)discarded++;
 }
 const pixels=a.width*a.height;
 if(editable===0||editable===pixels)throw new Error("Mask must contain edited and protected pixels");
 const png=await sharp(result,{raw:{width:a.width,height:a.height,channels:4}}).png().toBuffer();
 if(png.length>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Output byte limit");
 // Decode the actual output, not merely the intermediate buffer.
 const saved=await decode(png);
 if(!saved.data.equals(result))throw new Error("Output pixel verification failed");
 return {png,report:{width:a.width,height:a.height,originalSha256:hash(original),candidateSha256:hash(candidate),maskSha256:hash(mask),outputSha256:hash(png),editablePixels:editable,protectedPixels:pixels-editable,changedEditablePixels:changed,discardedOutsideChanges:discarded,protectedPixelsExactlyPreserved:true,artisticQualityVerified:false}};
}
export async function enlargeCreativeImage(original:Buffer,scale:2|3|4){
 if(![2,3,4].includes(scale))throw new Error("Invalid scale");
 const d=await decode(original),width=d.width*scale,height=d.height*scale;
 if(width*height>IMAGE_INSPECTION_LIMITS.pixels)throw new Error("Output pixel limit");
 const png=await sharp(d.data,{raw:{width:d.width,height:d.height,channels:4}}).resize(width,height,{kernel:"lanczos3"}).png().toBuffer();
 if(png.length>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Output byte limit");
 return {png,report:{width,height,scale,originalSha256:hash(original),outputSha256:hash(png),method:"lanczos3",generative:false,artisticQualityVerified:false}};
}
