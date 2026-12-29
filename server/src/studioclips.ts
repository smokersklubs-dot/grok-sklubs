import type { StudioEffect } from "./studioeffects.js";

export const clipShapes = ["circle", "ellipse", "diamond", "rounded"] as const;
export const clipBlends = ["multiply", "screen", "overlay", "soft-light", "lighten", "darken", "difference", "color-dodge", "color-burn", "hard-light", "exclusion", "hue", "saturation", "color", "luminosity"] as const;
export interface ChromaKey { color: string; tolerance: number; softness: number; spill: number }
export interface StudioClip {
  id: string;
  kind: "visual" | "audio";
  name: string;
  path: string;
  start: number;
  inPoint: number;
  outPoint: number;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  volume?: number;
  /** Stereo balance: -1 left, 0 unchanged, +1 right. Attenuates the opposite channel without crossfeed. */
  balance?: number;
  /** Linear audio envelope, anchored in source seconds just like picture keyframes. */
  levels?: ClipLevel[];
  fit?: "contain" | "cover";
  shape?: typeof clipShapes[number];
  blend?: typeof clipBlends[number];
  flipX?: true;
  flipY?: true;
  rotation?: number;
  chroma?: ChromaKey;
  /** Fractions removed on each edge before fitting and animating the source. */
  crop?: { left: number; top: number; right: number; bottom: number };
  /** Switched off on the timeline: kept in the montage but neither seen nor heard (preview and export). */
  off?: true;
  /** Animation steps of a picture layer, at source times (seconds of the file): the editor glides between them. */
  keys?: StudioClipKey[];
  /** Playback speed (0.25–4, absent = 1): the clip lasts (outPoint − inPoint) / speed on the timeline. */
  speed?: number;
  /** With a speed: the voice changes pitch too (absent: the pitch is kept). */
  pitch?: true;
  /** Zoom steps inside a picture layer, at source times: punch-ins and smooth zooms (100–300 %). */
  zoom?: StudioZoomKey[];
  /** Voice cleaning of a sound: `path` is then the cleaned copy (in audio/), `cleanOf` the untouched original. */
  clean?: StudioCleanLevel;
  cleanOf?: string;
  /** Looks on a picture layer (studioeffects.ts), checked by the project validators. */
  effects?: StudioEffect[];
}
export interface ClipLevel { t: number; gain: number }
export function levelAt(levels: readonly ClipLevel[], t: number) {
  if (!levels.length) return 1;
  const i = levels.findIndex(k => k.t > t);
  if (i < 0) return levels[levels.length - 1].gain;
  if (!i) return levels[0].gain;
  const a = levels[i - 1], b = levels[i];
  return a.gain + (b.gain - a.gain) * (t - a.t) / (b.t - a.t);
}

export interface StudioClipKey { t: number; x?: number; y?: number; scale?: number; opacity?: number; rotation?: number }
export const studioZoomEases = ["linear", "smooth", "bounce"] as const;
export type StudioZoomEase = (typeof studioZoomEases)[number];
/** At source time `t`: the picture enlarged `scale` times (1–3) around the point (x, y) of the picture (0–1). */
export interface StudioZoomKey { t: number; scale: number; x: number; y: number; ease?: StudioZoomEase }
export const studioCleanLevels = ["light", "medium", "strong"] as const;
export type StudioCleanLevel = (typeof studioCleanLevels)[number];
export const MIN_SPEED = 0.25, MAX_SPEED = 4;
export const MAX_ZOOM_KEYS = 120;

/** How long a clip lasts on the timeline, its speed included. */
export const clipLength = (c: Pick<StudioClip, "inPoint" | "outPoint" | "speed">) => (c.outPoint - c.inPoint) / (c.speed ?? 1);
/** The time in the source file shown or heard at timeline time `t`. */
export const sourceAt = (c: Pick<StudioClip, "inPoint" | "start" | "speed">, t: number) => c.inPoint + (t - c.start) * (c.speed ?? 1);
export const MAX_CLIP_KEYS = 32;
export const MAX_MARKERS = 200;

export const MAX_PROJECT_SECONDS = 300;
export const MAX_SHOTS = 60;
export const MAX_CLIPS = 48;
const visual = /^uploads\/[^/\\]{1,180}\.(?:png|jpe?g|webp|gif|mp4|webm|mov)$/i;
const audio = /^(?:(?:uploads|audio)\/[^/\\]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus)|uploads\/[^/\\]{1,180}\.(?:mp4|webm|mov))$/i;
const between = (n: unknown, low: number, high: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;
export const validBalance = (v:unknown): v is number | undefined => v === undefined || between(v,-1,1);
/** Linear gain for each existing stereo channel. Center keeps the original level and stereo image. */
export function balanceGains(v?:number): {left:number;right:number} {
  if (!validBalance(v)) throw Error("Invalid audio balance");
  const x=v??0;
  return {left:1-Math.max(0,x),right:1+Math.min(0,x)};
}

function validComposite(c: StudioClip) {
  const { shape, blend, flipX, flipY, rotation, chroma } = c;
  if (c.kind !== "visual") return [c.crop, shape, blend, flipX, flipY, rotation, chroma].every(v => v === undefined);
  const crop = c.crop;
  if (crop !== undefined && (c.kind !== "visual" || !crop || typeof crop !== "object" || Array.isArray(crop) ||
      Object.keys(crop).length !== 4 || !between(crop.left, 0, .95) || !between(crop.top, 0, .95) ||
      !between(crop.right, 0, .95) || !between(crop.bottom, 0, .95) ||
      crop.left + crop.right > .950001 || crop.top + crop.bottom > .950001)) return false;
  if ((shape !== undefined && !clipShapes.includes(shape)) || (blend !== undefined && !clipBlends.includes(blend)) ||
      (flipX !== undefined && flipX !== true) || (flipY !== undefined && flipY !== true) ||
      (rotation !== undefined && !between(rotation, -360, 360))) return false;
  return chroma === undefined || (!!chroma && typeof chroma === "object" && !Array.isArray(chroma) &&
    Object.keys(chroma).length === 4 && typeof chroma.color === "string" && /^#[0-9a-f]{6}$/i.test(chroma.color) &&
    between(chroma.tolerance, 0, 1) && between(chroma.softness, 0, 1) && between(chroma.spill, 0, 1));
}

export function validClips(input: unknown): input is StudioClip[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || input.length > MAX_CLIPS) return false;
  const ids = new Set<string>();
  for (const c of input) {
    if (!c || typeof c.id !== "string" || !/^[\w-]{1,64}$/.test(c.id) || ids.has(c.id) ||
        typeof c.name !== "string" || !c.name.trim() || c.name.length > 100 ||
        !["visual", "audio"].includes(c.kind) || typeof c.path !== "string" ||
        !(c.kind === "visual" ? visual : audio).test(c.path) ||
        !between(c.start, 0, MAX_PROJECT_SECONDS) || !between(c.inPoint, 0, 86400) ||
        !between(c.outPoint, 0, 86400) || c.outPoint - c.inPoint < 0.039999 ||
        (c.speed !== undefined && (!between(c.speed, MIN_SPEED, MAX_SPEED) || c.speed === 1)) ||
        (c.pitch !== undefined && (c.pitch !== true || c.speed === undefined)) ||
        c.start + clipLength(c) > MAX_PROJECT_SECONDS + 0.000001 ||
        !between(c.x ?? 0.5, 0, 1) || !between(c.y ?? 0.5, 0, 1) ||
        !between(c.scale ?? 0.5, 0.02, 1) || !between(c.opacity ?? 1, 0, 1) ||
        !between(c.volume ?? 1, 0, 1) ||
        !validBalance(c.balance) || (c.balance !== undefined && c.kind !== "audio") ||
        (c.fit !== undefined && (c.kind !== "visual" || !["contain", "cover"].includes(c.fit))) ||
        !validComposite(c) ||
        (c.off !== undefined && c.off !== true) || !validKeys(c) || !validZoom(c) || !validClean(c)) return false;
    if (c.levels !== undefined && (c.kind !== "audio" || !Array.isArray(c.levels) ||
        !c.levels.length || c.levels.length > MAX_CLIP_KEYS || c.levels.some((k: ClipLevel, i: number) =>
          !k || !between(k.t, 0, 86400) || !between(k.gain, 0, 1) || (i > 0 && k.t - c.levels[i - 1].t < .000999)))) return false;
    ids.add(c.id);
  }
  return true;
}

function validKeys(c: StudioClip) {
  if (c.keys === undefined) return true;
  if (c.kind !== "visual" || !Array.isArray(c.keys) || !c.keys.length || c.keys.length > MAX_CLIP_KEYS) return false;
  let last = -1;
  for (const k of c.keys) {
    if (!k || typeof k !== "object" || !between(k.t, 0, 86400) || k.t <= last ||
        (k.x !== undefined && !between(k.x, 0, 1)) || (k.y !== undefined && !between(k.y, 0, 1)) ||
        (k.rotation !== undefined && !between(k.rotation, -360, 360)) ||
        (k.scale !== undefined && !between(k.scale, 0.02, 1)) || (k.opacity !== undefined && !between(k.opacity, 0, 1))) return false;
    last = k.t;
  }
  return true;
}

function validZoom(c: StudioClip) {
  if (c.zoom === undefined) return true;
  if (c.kind !== "visual" || !Array.isArray(c.zoom) || !c.zoom.length || c.zoom.length > MAX_ZOOM_KEYS) return false;
  let last = -1;
  for (const k of c.zoom) {
    if (!k || typeof k !== "object" || !between(k.t, 0, 86400) || k.t <= last || !between(k.scale, 1, 3) ||
        !between(k.x, 0, 1) || !between(k.y, 0, 1) || (k.ease !== undefined && !studioZoomEases.includes(k.ease))) return false;
    last = k.t;
  }
  return true;
}

function validClean(c: StudioClip) {
  if (c.clean === undefined && c.cleanOf === undefined) return true;
  return c.kind === "audio" && studioCleanLevels.includes(c.clean as StudioCleanLevel) && typeof c.cleanOf === "string" &&
    audio.test(c.cleanOf) && /^audio\/[^/\\]{1,180}\.m4a$/i.test(c.path) && c.cleanOf !== c.path;
}

/** A timeline marker (M): a moment of the film, optionally named and coloured (FilmCraft-style review notes). */
export interface StudioMarker { t: number; name?: string; color?: string }
const markerColor = /^#[0-9a-f]{6}$/i;
const cleanMarkerName = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "");

/** Markers put on the timeline (M): sorted moments of the film. Plain numbers (older projects) or named objects. */
export function validMarkers(input: unknown, duration: number): input is (number | StudioMarker)[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || input.length > MAX_MARKERS) return false;
  let last = -1;
  for (const m of input) {
    const t = typeof m === "number" ? m : m && typeof m === "object" ? (m as StudioMarker).t : NaN;
    if (!between(t, 0, duration + 0.000001) || t <= last) return false;
    if (typeof m === "object" && m !== null) {
      const o = m as StudioMarker;
      if (o.name !== undefined && (typeof o.name !== "string" || o.name.trim().length > 60 || cleanMarkerName(o.name) !== o.name.trim().slice(0, 60) || /[\u0000-\u001f\u007f]/.test(o.name))) return false;
      if (o.color !== undefined && (typeof o.color !== "string" || !markerColor.test(o.color))) return false;
    }
    last = t;
  }
  return true;
}

/** The markers as stored: objects (numbers from older projects become {t}). Input must have passed validMarkers. */
export function cleanMarkers(input: readonly (number | StudioMarker)[] | undefined): StudioMarker[] | undefined {
  if (!input?.length) return undefined;
  return input.map((m) => typeof m === "number" ? { t: m } : {
    t: m.t,
    ...(cleanMarkerName(m.name) ? { name: cleanMarkerName(m.name) } : {}),
    ...(m.color && markerColor.test(m.color) ? { color: m.color } : {}),
  });
}

const csvCell = (v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const timecode = (t: number) => {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
};
/** Review-notes export (FilmCraft-style): one row per marker, with its duration to the next. */
export function markersCsv(markers: readonly StudioMarker[]): string {
  const rows = ["time_s,timecode,name,color,duration_s"];
  markers.forEach((m, i) => {
    const next = markers[i + 1];
    rows.push([m.t.toFixed(3), timecode(m.t), csvCell(m.name ?? ""), csvCell(m.color ?? ""), next ? (next.t - m.t).toFixed(3) : ""].join(","));
  });
  return rows.join("\r\n") + "\r\n";
}

/** The montage as it is played and exported: layers switched off on the timeline are left out. */
export function playable<T extends { clips?: StudioClip[] }>(story: T): T {
  if (!story.clips?.some(c => c.off)) return story;
  const clips = story.clips.filter(c => !c.off);
  if (clips.length) return { ...story, clips };
  const { clips: _all, ...rest } = story;
  return rest as T;
}
