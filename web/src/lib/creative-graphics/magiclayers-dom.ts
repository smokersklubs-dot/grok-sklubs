import { magicZones, type Zone } from "./magiclayers";
import { cropPixels, type ImageCrop } from "./document.ts";
import { maskedImage } from "./alpha-matte.ts";
export interface PngZone extends Omit<Zone, "rgba"> { src: string }
const WORK = 1024; // working size: a bigger picture is analysed (and its layers stored) at this size
/** Browser side of Magic Layers: decodes the embedded image, separates it, and encodes each zone as a transparent PNG. */
export async function magicSplit(src: string, k: number, crop?: ImageCrop, mask?: string): Promise<{ w: number; h: number; zones: PngZone[] }> {
  const img = await maskedImage(src,mask);
  const box = cropPixels(crop,img.width,img.height);
  const s = Math.min(1, WORK / Math.max(box.width, box.height)), w = Math.max(1, Math.round(box.width * s)), h = Math.max(1, Math.round(box.height * s));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const cx = cv.getContext("2d", { willReadFrequently: true }); if (!cx) throw Error("Canvas unavailable");
  cx.drawImage(img, box.x, box.y, box.width, box.height, 0, 0, w, h);
  const zones = magicZones(cx.getImageData(0, 0, w, h).data, w, h, k);
  return { w, h, zones: zones.map(({ rgba, ...z }) => {
    const c = document.createElement("canvas"); c.width = z.width; c.height = z.height;
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), z.width, z.height), 0, 0);
    return { ...z, src: c.toDataURL("image/png") };
  }) };
}
