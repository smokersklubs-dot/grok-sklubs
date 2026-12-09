import type { StudioEffect } from "./studioeffects.js";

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
  /** Optional linear fades in timeline seconds, only on audio clips. */
  fadeIn?: number;
  fadeOut?: number;
  fit?: "contain" | "cover";
  /** A round picture layer (a presenter in a corner): the largest circle in the layer's rectangle. */
  shape?: "circle";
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
export interface StudioClipKey { t: number; x?: number; y?: number; scale?: number; opacity?: number }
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
/** Shared preview envelope: proportionally shorten overlapping fades after trim or speed changes. */
export function audioFadeLevel(length:number, local:number, fadeIn=0, fadeOut=0):number {
  if(length<=0||local<0||local>length)return 0;
  const sum=fadeIn+fadeOut,scale=sum>length?length/sum:1;
  const a=fadeIn*scale,b=fadeOut*scale;
  return Math.max(0,Math.min(1,a?local/a:1,b?(length-local)/b:1));
}
export const MAX_CLIP_KEYS = 32;
export const MAX_MARKERS = 200;

export const MAX_PROJECT_SECONDS = 300;
export const MAX_SHOTS = 60;
export const MAX_CLIPS = 48;
const visual = /^uploads\/[^/\\]{1,180}\.(?:png|jpe?g|webp|gif|mp4|webm|mov)$/i;
const audio = /^(?:(?:uploads|audio)\/[^/\\]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus)|uploads\/[^/\\]{1,180}\.(?:mp4|webm|mov))$/i;
const between = (n: unknown, low: number, high: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;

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
        (c.fadeIn !== undefined && (c.kind !== "audio" || !between(c.fadeIn,0,5))) ||
        (c.fadeOut !== undefined && (c.kind !== "audio" || !between(c.fadeOut,0,5))) ||
        (c.fit !== undefined && (c.kind !== "visual" || !["contain", "cover"].includes(c.fit))) ||
        (c.shape !== undefined && (c.kind !== "visual" || c.shape !== "circle")) ||
        (c.off !== undefined && c.off !== true) || !validKeys(c) || !validZoom(c) || !validClean(c)) return false;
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

/** Markers put on the timeline (M): sorted moments of the film, in seconds. */
export function validMarkers(input: unknown, duration: number): input is number[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || input.length > MAX_MARKERS) return false;
  let last = -1;
  for (const m of input) { if (!between(m, 0, duration + 0.000001) || m <= last) return false; last = m; }
  return true;
}

/** The montage as it is played and exported: layers switched off on the timeline are left out. */
export function playable<T extends { clips?: StudioClip[] }>(story: T): T {
  if (!story.clips?.some(c => c.off)) return story;
  const clips = story.clips.filter(c => !c.off);
  if (clips.length) return { ...story, clips };
  const { clips: _all, ...rest } = story;
  return rest as T;
}
