// WD02.4 — bounded, provider-neutral raster processing. No network, paths or persistence.
import sharp from "sharp";
import { createHash } from "node:crypto";

export const IMAGE_LIMITS = Object.freeze({ bytes: 16 * 1024 * 1024, pixels: 24_000_000, dimension: 8192, output: 4096, maskPixels: 8_000_000 });
type InputFormat = "png" | "jpeg" | "webp";
type OutputFormat = "png" | "webp" | "avif";
type ImageOptions = { format: OutputFormat; width: number; height: number; quality?: number };
function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}
export function identifyRaster(input: Buffer): InputFormat {
  if (!Buffer.isBuffer(input) || input.length < 12 || input.length > IMAGE_LIMITS.bytes) throw new TypeError("Invalid image size");
  if (input.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (input[0] === 255 && input[1] === 216 && input[2] === 255) return "jpeg";
  if (input.toString("ascii",0,4) === "RIFF" && input.toString("ascii",8,12) === "WEBP") return "webp";
  throw new TypeError("Unsupported raster format");
}
export function validateImageOptions(o: ImageOptions): Required<ImageOptions> {
  if (!o || !["png","webp","avif"].includes(o.format) || !integer(o.width,1,IMAGE_LIMITS.output) || !integer(o.height,1,IMAGE_LIMITS.output) || (o.quality !== undefined && !integer(o.quality,1,100))) throw new TypeError("Invalid image options");
  return {format:o.format,width:o.width,height:o.height,quality:o.quality ?? 82};
}
async function validatedImage(input: Buffer, maxPixels:number=IMAGE_LIMITS.pixels) {
  const format=identifyRaster(input);
  const bytes=Buffer.from(input); // isolate caller mutations while asynchronous decode is running
  const image=sharp(bytes,{limitInputPixels:maxPixels,failOn:"error",sequentialRead:true});
  const m=await image.metadata();
  if (m.format!==format || !integer(m.width,1,IMAGE_LIMITS.dimension) || !integer(m.height,1,IMAGE_LIMITS.dimension) || m.width*m.height>maxPixels || (m.pages??1)!==1) throw new TypeError("Invalid or multi-frame raster");
  return image;
}
function result(data: Buffer, info: {width:number;height:number;format:string}) {
  return {data,width:info.width,height:info.height,format:info.format,bytes:data.length,sha256:createHash("sha256").update(data).digest("hex")};
}
export async function optimizeRaster(input: Buffer, options: ImageOptions) {
  const o=validateImageOptions(options);
  let image=(await validatedImage(input)).autoOrient().resize({width:o.width,height:o.height,fit:"inside",withoutEnlargement:true}).toColourspace("srgb");
  // Sharp strips EXIF and other source metadata unless explicitly requested. Preserve alpha.
  if(o.format==="png")image=image.png({compressionLevel:9});
  else if(o.format==="webp")image=image.webp({quality:o.quality,alphaQuality:100});
  else image=image.avif({quality:o.quality,effort:4});
  const {data,info}=await image.toBuffer({resolveWithObject:true});
  return result(data,{...info,format:o.format});
}
export function multiplyAlpha(rgba: Buffer, mask: Uint8Array, width: number, height: number): Buffer {
  if(!integer(width,1,IMAGE_LIMITS.dimension)||!integer(height,1,IMAGE_LIMITS.dimension)||width*height>IMAGE_LIMITS.maskPixels||!Buffer.isBuffer(rgba)||!(mask instanceof Uint8Array)||rgba.length!==width*height*4||mask.length!==width*height)throw new TypeError("Invalid mask geometry");
  const out=Buffer.from(rgba);
  for(let i=0;i<mask.length;i++)out[i*4+3]=Math.round(out[i*4+3]*mask[i]/255);
  return out;
}
/** Mask coordinates refer to the auto-oriented raster; mask is one byte per pixel, 0 transparent, 255 retained. */
export async function applyAlphaMask(input: Buffer, mask: Uint8Array, width: number, height: number) {
  if(!integer(width,1,IMAGE_LIMITS.dimension)||!integer(height,1,IMAGE_LIMITS.dimension)||width*height>IMAGE_LIMITS.maskPixels||!(mask instanceof Uint8Array)||mask.length!==width*height)throw new TypeError("Invalid mask geometry");
  const maskCopy=Buffer.from(mask);
  const image=(await validatedImage(input,IMAGE_LIMITS.maskPixels)).autoOrient().toColourspace("srgb").ensureAlpha().raw();
  const {data,info}=await image.toBuffer({resolveWithObject:true});
  if(info.width!==width||info.height!==height||info.channels!==4)throw new TypeError("Mask does not match oriented raster");
  const rgba=multiplyAlpha(data,maskCopy,width,height);
  const encoded=await sharp(rgba,{raw:{width,height,channels:4}}).png().toBuffer({resolveWithObject:true});
  return result(encoded.data,encoded.info);
}
