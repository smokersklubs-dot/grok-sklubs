import sharp from "sharp";
import {createHash} from "node:crypto";
export const IMAGE_INSPECTION_LIMITS={bytes:20_000_000,pixels:4_194_304} as const;
const formats=["png","jpeg","webp"] as const;
export type Region={x:number;y:number;width:number;height:number};
async function decode(bytes:Buffer){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>IMAGE_INSPECTION_LIMITS.bytes)throw new Error("Image byte limit");
 const options={limitInputPixels:IMAGE_INSPECTION_LIMITS.pixels,failOn:"error" as const};
 const meta=await sharp(bytes,options).metadata();
 if(!formats.some(f=>f===meta.format)||!meta.width||!meta.height||meta.width*meta.height>IMAGE_INSPECTION_LIMITS.pixels||(meta.pages??1)!==1||(meta.orientation??1)!==1)throw new Error("Unsupported image format, orientation, dimensions or animation");
 const {data,info}=await sharp(bytes,options).toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
 if(info.channels!==4||info.width!==meta.width||info.height!==meta.height||data.length!==info.width*info.height*4)throw new Error("Unexpected decoded image");
 return {data,width:info.width,height:info.height,format:meta.format!,sha256:createHash("sha256").update(bytes).digest("hex")};
}
export async function inspectCreativeImage(bytes:Buffer){
 const d=await decode(bytes);let transparent=0,opaque=0,nearBlack=0,nearWhite=0;
 for(let i=0;i<d.data.length;i+=4){const a=d.data[i+3];if(a<255)transparent++;if(a!==255)continue;opaque++;
 const r=d.data[i],g=d.data[i+1],b=d.data[i+2];if(Math.max(r,g,b)<=5)nearBlack++;if(Math.min(r,g,b)>=250)nearWhite++;}
 return {width:d.width,height:d.height,format:d.format,sha256:d.sha256,bytes:bytes.length,alphaPixels:transparent,opaquePixels:opaque,nearBlackOpaquePixels:nearBlack,nearWhiteOpaquePixels:nearWhite,decoded:true,artisticQualityVerified:false};
}
function regionOf(raw:unknown,width:number,height:number):Region{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Invalid region");
 const o=raw as Record<string,unknown>,keys=["x","y","width","height"];
 if(Object.keys(o).length!==4||keys.some(k=>!Object.hasOwn(o,k)||typeof o[k]!=="number"||!Number.isSafeInteger(o[k])))throw new Error("Invalid region");
 const r=o as Region;if(r.x<0||r.y<0||r.width<1||r.height<1||r.x+r.width>width||r.y+r.height>height)throw new Error("Region outside image");return r;
}
/** Strict decoded RGBA equality, not semantic identity. No resizing, registration, tolerance or aesthetic score. */
export async function compareOutsideRegion(before:Buffer,after:Buffer,region:unknown){
 const a=await decode(before),b=await decode(after);
 if(a.width!==b.width||a.height!==b.height)throw new Error("Image dimensions differ");
 const r=regionOf(region,a.width,a.height);
 let changedOutside=0,outsidePixels=0,changedInside=0,insidePixels=0;
 for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){const i=(y*a.width+x)*4,inside=x>=r.x&&x<r.x+r.width&&y>=r.y&&y<r.y+r.height;
 const changed=a.data[i]!==b.data[i]||a.data[i+1]!==b.data[i+1]||a.data[i+2]!==b.data[i+2]||a.data[i+3]!==b.data[i+3];
 if(inside){insidePixels++;if(changed)changedInside++;}else{outsidePixels++;if(changed)changedOutside++;}}
 return {beforeSha256:a.sha256,afterSha256:b.sha256,width:a.width,height:a.height,region:r,insidePixels,changedInside,outsidePixels,changedOutside,outsideExactlyPreserved:outsidePixels===0?null:changedOutside===0,artisticQualityVerified:false,notes:"Decoded pixel comparison only; lossy re-encoding and color changes may affect equality. No semantic identity or visual quality certification."};
}
