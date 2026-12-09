/** CS05.4: non-destructive crop of a transparent PNG, using the existing Sharp dependency. */
import sharp from "sharp";
const MAX_OUTPUT_BYTES=20_000_000;
const LIMIT_PIXELS=2048*2048;
export async function trimStudioCutout(bytes:Buffer,marginPercent:number,signal:AbortSignal){
 signal.throwIfAborted();
 if(!Number.isFinite(marginPercent)||marginPercent<0||marginPercent>20||!bytes.length||bytes.length>MAX_OUTPUT_BYTES)throw Error("Invalid cutout trim parameters");
 const image=sharp(bytes,{limitInputPixels:LIMIT_PIXELS,failOn:"error",animated:false});
 const meta=await image.metadata();
 if(meta.format!=="png"||!meta.hasAlpha||!meta.width||!meta.height||Math.max(meta.width,meta.height)>2048||(meta.pages??1)>1)throw Error("Invalid transparent PNG");
 const {data,info}=await image.toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const w=info.width,h=info.height;
 let left=w,top=h,right=-1,bottom=-1;
 // Keep every nonzero-alpha pixel, including soft antialiasing and hair.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(data[(y*w+x)*4+3]===0)continue;
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
 }
 signal.throwIfAborted();
 if(right<left)throw Error("The cutout has no visible pixels");
 const pad=Math.ceil(Math.max(right-left+1,bottom-top+1)*marginPercent/100);
 const x=Math.max(0,left-pad),y=Math.max(0,top-pad),endX=Math.min(w,right+1+pad),endY=Math.min(h,bottom+1+pad);
 const crop={left:x,top:y,width:endX-x,height:endY-y};
 const output=await sharp(data,{raw:{width:w,height:h,channels:4}}).extract(crop).png().toBuffer();
 signal.throwIfAborted();
 if(output.length>MAX_OUTPUT_BYTES)throw Error("Trimmed cutout exceeds output limit");
 return {bytes:output,crop,source:{width:w,height:h}};
}
