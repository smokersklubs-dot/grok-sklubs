/** Timed mouth shapes from a real acoustic analysis of each exact WAV, never from caption timing. */
export const VISEMES = ["rest", "closed", "teeth", "mid", "wide", "round", "pucker", "bite", "tongue"] as const;
export type Viseme = typeof VISEMES[number];

/** Original raster loops only support talk or idle. No track leaves the audio gate unchanged. */
export function isClosedViseme(shape: Viseme | null | undefined): boolean {
  return shape === "rest" || shape === "closed";
}

export interface VisemeCue { startMs: number; endMs: number; shape: Viseme }
export interface VisemeTrack { version: 1; durationMs: number; cues: VisemeCue[] }
const MAX_CUES = 512;
const MAX_MS = 30_000;

export function parseVisemeTrack(raw: unknown, audioMs: number): VisemeTrack | null {
  if (!raw || typeof raw !== "object" || !Number.isFinite(audioMs) || audioMs <= 0 || audioMs > MAX_MS) return null;
  const x = raw as Record<string, unknown>;
  if (x.version !== 1 || typeof x.durationMs !== "number" || !Number.isFinite(x.durationMs) ||
      Math.abs(x.durationMs - audioMs) > 25 || !Array.isArray(x.cues) || !x.cues.length || x.cues.length > MAX_CUES) return null;
  const cues: VisemeCue[] = [];
  let end = 0;
  for (const rawCue of x.cues) {
    if (!rawCue || typeof rawCue !== "object") return null;
    const { startMs, endMs, shape } = rawCue;
    if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < end || endMs <= startMs ||
        endMs > audioMs + 25 || !VISEMES.includes(shape)) return null;
    const clipped = Math.min(endMs, Math.round(audioMs));
    if (clipped <= startMs) return null;
    cues.push({ startMs, endMs: clipped, shape });
    end = endMs;
  }
  return { version: 1, durationMs: Math.round(audioMs), cues };
}

const MOUTH: Record<string, Viseme> = { X: "rest", A: "closed", B: "teeth", C: "mid", D: "wide", E: "round", F: "pucker", G: "bite", H: "tongue" };
/** Rhubarb JSON output has second-based intervals. Reject malformed or unknown shapes. */
export function rhubarbTrack(raw: unknown, audioMs: number): VisemeTrack | null {
  if (!raw || typeof raw !== "object") return null;
  const entries = (raw as Record<string, unknown>).mouthCues;
  if (!Array.isArray(entries) || entries.length > MAX_CUES) return null;
  const cues = [];
  for (const e of entries) {
    if (!e || typeof e !== "object" || typeof e.start !== "number" || typeof e.end !== "number" ||
        typeof e.value !== "string" || !Object.hasOwn(MOUTH, e.value)) return null;
    cues.push({ startMs: Math.round(e.start * 1000), endMs: Math.round(e.end * 1000), shape: MOUTH[e.value] });
  }
  return parseVisemeTrack({ version: 1, durationMs: Math.round(audioMs), cues }, audioMs);
}

/** Read against rendered playback time, not network arrival or transcription. Missing tracks return null. */
export function visemeAt(track: VisemeTrack | null | undefined, positionMs: number): Viseme | null {
  if (!track || !Number.isFinite(positionMs)) return null;
  if (positionMs < 0 || positionMs >= track.durationMs) return "rest";
  let lo = 0, hi = track.cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (track.cues[mid].endMs <= positionMs) lo = mid + 1; else hi = mid;
  }
  const cue = track.cues[lo];
  return cue && cue.startMs <= positionMs ? cue.shape : "rest";
}

/** Every character needs all nine exact, approved original-derived frames before activation. */
export type VisemeRig = Record<Viseme, string>;
export function validateVisemeRig(id: string, raw: unknown): VisemeRig | null {
  if (!/^[a-z]+-[a-z-]+$/.test(id) || !raw || typeof raw !== "object") return null;
  const rig = raw as Record<string, unknown>;
  for (const shape of VISEMES) {
    if (rig[shape] !== `/companions/visemes/256/${id}-${shape}.webp`) return null;
  }
  return Object.fromEntries(VISEMES.map(shape => [shape, rig[shape]])) as VisemeRig;
}

/** One active call and one bot; an old publisher cannot affect a new call. */
export class VisemeChannel {
  private scope: { botId: string; shape: Viseme | null; at: number } | null = null;
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }
  begin(botId: string): (shape: Viseme | null) => void {
    const scope = { botId, shape: null as Viseme | null, at: this.now() };
    this.scope = scope;
    return shape => {
      if (this.scope !== scope || (shape !== null && !VISEMES.includes(shape))) return;
      scope.shape = shape;
      scope.at = this.now();
    };
  }
  clear(): void { this.scope = null; }
  read(botId: string): Viseme | null {
    return this.scope?.botId === botId && this.now() - this.scope.at <= 220 ? this.scope.shape : null;
  }
}
