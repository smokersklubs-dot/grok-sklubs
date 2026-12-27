import { rasterHeader } from "./layer-manifest.ts";
type Raster = CanvasImageSource & { width: number; height: number };
/** Real alpha matte compositing, not AI subject segmentation. Source bytes and dimensions are never overwritten. */
export function applyAlphaMatte(source: Raster, matte: Raster, makeCanvas:()=>HTMLCanvasElement=()=>document.createElement("canvas")):HTMLCanvasElement {
  if(source.width!==matte.width||source.height!==matte.height||source.width<1||source.height<1)throw Error("Mask dimensions must match image");
  const out=makeCanvas();out.width=source.width;out.height=source.height;const ctx=out.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
  ctx.drawImage(matte,0,0);const data=ctx.getImageData(0,0,out.width,out.height).data;
  let visible=false,transparent=false;for(let i=3;i<data.length;i+=4){if(data[i]>0)visible=true;if(data[i]<255)transparent=true;if(visible&&transparent)break}
  if(!visible||!transparent)throw Error("Mask must contain both visible and transparent pixels");
  ctx.clearRect(0,0,out.width,out.height);ctx.drawImage(source,0,0);ctx.globalCompositeOperation="destination-in";ctx.drawImage(matte,0,0);ctx.globalCompositeOperation="source-over";return out;
}
export async function decodeImage(src:string):Promise<HTMLImageElement>{const img=new Image();img.src=src;await img.decode();return img}
export async function maskedImage(src:string,mask?:string):Promise<HTMLImageElement|HTMLCanvasElement> {
  const img=await decodeImage(src);
  if(!mask)return img;
  const h=rasterHeader(mask);if(h.width!==img.naturalWidth||h.height!==img.naturalHeight)throw Error("Mask dimensions must match image");
  const matte=await decodeImage(mask);
  if(img.width*img.height>16_000_000)throw Error("Image too large");
  return applyAlphaMatte(img,matte);
}
