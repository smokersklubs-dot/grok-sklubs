/**
 * « Mon fond »: the viewer's own photo or short video behind the conversation.
 *
 * The file never leaves the device: it is prepared in the browser and kept in IndexedDB, one per signed-in viewer
 * (like the other backdrop settings, which live in localStorage). Preparation keeps it light so the chat stays fluid:
 * - a photo is scaled to at most 2400 px on its long side and saved as WebP (JPEG where WebP cannot be written);
 * - a video with a known duration ≤ 10 s, light (≤ 6 MB) and within 1280 px is kept as is; any other video the browser can decode is
 *   replayed onto a canvas at most 1280 px wide and re-recorded (≤ 2.5 Mb/s) for its first 10 seconds, without sound.
 * A still picture (the video's first frame) is saved with it, for reduced motion, data saving and loading.
 */
import { canKeepVideo, videoBitrateForBudget, MAX_SECONDS, VIDEO_EDGE } from "./wallpaperVideoPlan.ts";
export { MAX_SECONDS } from "./wallpaperVideoPlan.ts";

export type CustomKind = "image" | "video";
export interface CustomWallpaper { kind: CustomKind; media: Blob; poster: Blob; width: number; height: number; duration: number; savedAt: number }
export type PrepareError = "unreadable" | "too-large" | "unsupported";
export class WallpaperPrepareError extends Error { constructor(readonly code: PrepareError) { super(code); } }

export const MAX_INPUT_BYTES = 200 * 1024 * 1024; // what we accept to read; the saved file is far smaller
export const MAX_SAVED_BYTES = 12 * 1024 * 1024;
const IMAGE_EDGE = 2400;

const DB = "sklubot-wallpaper", STORE = "custom";
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(DB, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode); const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}
const key = (viewer: string) => "v1:" + viewer;
export async function readCustom(viewer: string): Promise<CustomWallpaper | undefined> {
  if (!viewer) return undefined;
  try {
    const v = await tx<unknown>("readonly", s => s.get(key(viewer)));
    const o = v as CustomWallpaper | undefined;
    return o && (o.kind === "image" || o.kind === "video") && o.media instanceof Blob && o.poster instanceof Blob ? o : undefined;
  } catch { return undefined; }
}
export async function saveCustom(viewer: string, value: CustomWallpaper): Promise<boolean> {
  if (!viewer) return false;
  try { await tx("readwrite", s => s.put(value, key(viewer))); notify(); return true; } catch { return false; }
}
export async function removeCustom(viewer: string): Promise<boolean> {
  if (!viewer) return false;
  try { await tx("readwrite", s => s.delete(key(viewer))); notify(); return true; } catch { return false; }
}
/** Same-tab listeners (the layer and the dialog) refresh when « Mon fond » changes. */
const listeners = new Set<() => void>();
function notify() { for (const f of listeners) f(); }
export function onCustomChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

function fit(w: number, h: number, edge: number) {
  const k = Math.min(1, edge / Math.max(w, h));
  return { width: Math.max(2, Math.round(w * k / 2) * 2), height: Math.max(2, Math.round(h * k / 2) * 2) };
}
function canvasBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => {
    if (b && b.type === "image/webp") resolve(b);
    else canvas.toBlob(j => j ? resolve(j) : reject(new WallpaperPrepareError("unreadable")), "image/jpeg", quality);
  }, "image/webp", quality));
}
function draw(source: CanvasImageSource, width: number, height: number) {
  const c = document.createElement("canvas"); c.width = width; c.height = height;
  const ctx = c.getContext("2d"); if (!ctx) throw new WallpaperPrepareError("unsupported");
  ctx.drawImage(source, 0, 0, width, height); return c;
}

export async function prepareImage(file: Blob): Promise<CustomWallpaper> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new WallpaperPrepareError("unreadable"); }
  try {
    const size = fit(bitmap.width, bitmap.height, IMAGE_EDGE);
    const media = await canvasBlob(draw(bitmap, size.width, size.height));
    const small = fit(bitmap.width, bitmap.height, 480);
    const poster = await canvasBlob(draw(bitmap, small.width, small.height), 0.7);
    if (media.size > MAX_SAVED_BYTES) throw new WallpaperPrepareError("too-large");
    return { kind: "image", media, poster, ...size, duration: 0, savedAt: Date.now() };
  } finally { bitmap.close(); }
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
    const fail = () => reject(new WallpaperPrepareError("unreadable"));
    const timer = window.setTimeout(fail, 20_000);
    v.onerror = () => { window.clearTimeout(timer); fail(); };
    v.onloadeddata = () => { window.clearTimeout(timer); v.videoWidth && v.videoHeight ? resolve(v) : fail(); };
    v.src = url;
  });
}
function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>(resolve => { const done = () => { v.removeEventListener("seeked", done); resolve(); }; v.addEventListener("seeked", done); v.currentTime = t; window.setTimeout(done, 3000); });
}
function recorderType() {
  if (typeof MediaRecorder === "undefined") return "";
  return ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4;codecs=avc1", "video/mp4"].find(t => MediaRecorder.isTypeSupported(t)) ?? "";
}

/** Replays the first seconds onto a canvas and records them: shorter, smaller, silent. */
async function reencode(v: HTMLVideoElement, seconds: number, bitrate: number, onProgress?: (p: number) => void): Promise<Blob> {
  const type = recorderType();
  if (!type) throw new WallpaperPrepareError("unsupported");
  const size = fit(v.videoWidth, v.videoHeight, VIDEO_EDGE);
  const canvas = document.createElement("canvas"); canvas.width = size.width; canvas.height = size.height;
  const ctx = canvas.getContext("2d"); if (!ctx) throw new WallpaperPrepareError("unsupported");
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate });
  const parts: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise<void>(resolve => { rec.onstop = () => resolve(); });
  await seek(v, 0);
  let raf = 0;
  const paint = () => {
    ctx.drawImage(v, 0, 0, size.width, size.height);
    onProgress?.(Math.min(1, v.currentTime / seconds));
    if (v.currentTime >= seconds || v.ended) { if (rec.state !== "inactive") rec.stop(); v.pause(); return; }
    raf = requestAnimationFrame(paint);
  };
  ctx.drawImage(v, 0, 0, size.width, size.height);
  rec.start(250);
  try { await v.play(); } catch { rec.stop(); throw new WallpaperPrepareError("unsupported"); }
  raf = requestAnimationFrame(paint);
  const guard = window.setTimeout(() => { if (rec.state !== "inactive") rec.stop(); }, (seconds + 8) * 1000);
  await stopped; cancelAnimationFrame(raf); window.clearTimeout(guard); v.pause();
  for (const t of stream.getTracks()) t.stop();
  return new Blob(parts, { type: type.split(";")[0] });
}

export async function prepareVideo(file: Blob, onProgress?: (p: number) => void): Promise<CustomWallpaper> {
  const url = URL.createObjectURL(file);
  try {
    const v = await loadVideo(url);
    const sourceDuration = v.duration;
    const duration = Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : MAX_SECONDS;
    await seek(v, Math.min(0.1, duration / 2));
    const still = fit(v.videoWidth, v.videoHeight, 960);
    const poster = await canvasBlob(draw(v, still.width, still.height), 0.75);
    const keep = canKeepVideo(sourceDuration, file.size, v.videoWidth, v.videoHeight);
    const seconds = Math.min(MAX_SECONDS, duration);
    const budget = videoBitrateForBudget(file.size, seconds);
    let media = keep ? file : await reencode(v, seconds, budget, onProgress);
    // MediaRecorder bitrate is a hint. Try one smaller budget if the first valid
    // render exceeds the source; keep the better valid result, never loop.
    if (!keep && media.size >= file.size && budget > 32_000) {
      const lower = videoBitrateForBudget(Math.floor(file.size * file.size / media.size * 0.75), seconds);
      if (lower < budget) {
        try { const retry = await reencode(v, seconds, lower, onProgress); if (retry.size > 0 && retry.size < media.size) media = retry; }
        catch { /* The earlier successful render remains available. */ }
      }
    }
    if (!media.size) throw new WallpaperPrepareError("unsupported");
    if (media.size > MAX_SAVED_BYTES) throw new WallpaperPrepareError("too-large");
    const size = keep ? { width: v.videoWidth, height: v.videoHeight } : fit(v.videoWidth, v.videoHeight, VIDEO_EDGE);
    return { kind: "video", media, poster, ...size, duration: Math.min(MAX_SECONDS, duration), savedAt: Date.now() };
  } finally { URL.revokeObjectURL(url); }
}

export async function prepareWallpaper(file: File, onProgress?: (p: number) => void): Promise<CustomWallpaper> {
  if (file.size > MAX_INPUT_BYTES) throw new WallpaperPrepareError("too-large");
  if (file.type.startsWith("image/")) return prepareImage(file);
  if (file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm)$/i.test(file.name)) return prepareVideo(file, onProgress);
  throw new WallpaperPrepareError("unsupported");
}
