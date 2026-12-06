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
  fit?: "contain" | "cover";
  /** Switched off on the timeline: kept in the montage but neither seen nor heard (preview and export). */
  off?: true;
  /** Animation steps of a picture layer, at source times (seconds of the file): the editor glides between them. */
  keys?: StudioClipKey[];
}
export interface StudioClipKey { t: number; x?: number; y?: number; scale?: number; opacity?: number }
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
        c.start + (c.outPoint - c.inPoint) > MAX_PROJECT_SECONDS + 0.000001 ||
        !between(c.x ?? 0.5, 0, 1) || !between(c.y ?? 0.5, 0, 1) ||
        !between(c.scale ?? 0.5, 0.02, 1) || !between(c.opacity ?? 1, 0, 1) ||
        !between(c.volume ?? 1, 0, 1) ||
        (c.fit !== undefined && (c.kind !== "visual" || !["contain", "cover"].includes(c.fit))) ||
        (c.off !== undefined && c.off !== true) || !validKeys(c)) return false;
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
