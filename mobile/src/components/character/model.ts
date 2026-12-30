import type { Bot, Live } from "../../api/types";
import { companionLiveState } from "../../../../server/src/clientshared/companionPresence";

export type CharacterState = "idle" | "working" | "waiting" | "thinking" | "speaking" | "listening" | "happy" | "sleeping" | "euphoric";
export type Look = Partial<Bot["character"]>;
type Call = { status: string; speaking: boolean; muted: boolean; outputAudible?: boolean | null };

/** Same real activity priorities as the web. A reply is not a verified success. */
export function stateOf(live: Pick<Live, "running" | "awaiting"> & Partial<Pick<Live, "activity" | "tasks">> | undefined, call?: Call | null): CharacterState {
  const liveActivity = companionLiveState(live);
  if (liveActivity === "waiting") return "waiting";
  if (call?.status === "live" && call.speaking) return call.outputAudible === false ? (call.muted ? "idle" : "listening") : "speaking";
  if (liveActivity !== "idle") return liveActivity;
  if (call?.status === "live" && !call.muted) return "listening";
  return "idle";
}

export function familyOf(look: Look): "companion" | "mascot" | "dots" | "muse" {
  // « Compagnons » (server companions.ts): the server always sends a companion bot's picture id.
  if (look.type === "companion") return "companion";
  return look.type === "dots" || look.type === "muse" ? look.type : "mascot";
}
const COMPANION_ID = /^[a-z]+-[a-z-]+$/;
/** The companion's picture on the bot's own server (web/public/companions): 96 px, or 256 px for large faces. */
export function companionUri(origin: string | null, companion: unknown, size: number, scale = 2): string | null {
  if (!origin) return null;
  const id = typeof companion === "string" && COMPANION_ID.test(companion) ? companion : "boule-violet";
  return `${origin.replace(/\/+$/, "")}/companions/${size * scale > 96 ? 256 : 96}/${id}.webp`;
}
export function intensityOf(look: Look): number {
  return Math.max(0.08, Math.min(1, Number.isFinite(look.intensity) ? look.intensity! : 0.6));
}

export interface Motion { duration: number; y: number; angle: number; stretch: number }
const STILL: Motion = { duration: 0, y: 0, angle: 0, stretch: 0 };
/** Distances use the SVG coordinate space, so small and large instances keep the same rhythm. */
export function motionFor(state: CharacterState, look: Look, size: number, allowed: boolean): Motion {
  const amp = intensityOf(look);
  if (!allowed || size < 32 || (state === "idle" && look.idle === "still")) return STILL;
  let motion: Motion;
  if (state === "working") motion = { duration: familyOf(look) === "muse" ? 900 : 550, y: -5, angle: 0, stretch: 0.035 };
  else if (state === "thinking") motion = { duration: 1500, y: -2, angle: -5, stretch: 0.015 };
  else if (state === "waiting") motion = { duration: 2100, y: 0, angle: 4, stretch: 0 };
  // No metronomic talking bounce: the actual rendered PCM drives a separate body envelope.
  // Legacy/device TTS keeps only subtle posture and the existing raster talking loop.
  else if (state === "speaking") motion = { duration: 1800, y: -0.6, angle: 0, stretch: 0 };
  else if (state === "listening") motion = { duration: 2100, y: -0.8, angle: 1.6, stretch: 0.008 };
  else if (state === "happy" || state === "euphoric") motion = { duration: 400, y: -5, angle: 3, stretch: 0.04 };
  else if (state === "sleeping") motion = { duration: 3600, y: 0, angle: 0, stretch: 0.012 };
  else switch (look.idle ?? "breathe") {
    case "float": motion = { duration: 2300, y: -4, angle: 0, stretch: 0 }; break;
    case "sway": motion = { duration: 2200, y: 0, angle: 5, stretch: 0 }; break;
    case "bounce": motion = { duration: 1200, y: -4, angle: 0, stretch: 0.035 }; break;
    default: motion = { duration: 2400, y: -0.8, angle: 0, stretch: 0.025 };
  }
  return { ...motion, y: motion.y * amp * size / 116, angle: motion.angle * amp, stretch: motion.stretch * amp };
}

export function mix(a: string, b: string, amount: number): string {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((shift) => Math.round(((x >> shift) & 255) * amount + ((y >> shift) & 255) * (1 - amount)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [16, 8, 0].map((shift) => { const x = ((n >> shift) & 255) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
export const ACCENT: Record<string, string> = { ink: "#ff7aa2", clay: "#ffd166", ember: "#ffd166", amber: "#ff7aa2", moss: "#ff9fb8", teal: "#ffc09f", sky: "#ffd166", indigo: "#ffb3cf", plum: "#ffd166", rose: "#ffe08a", slate: "#ffb3cf" };

export type Arrangement = [number, number, number][];
/** Existing web Dots mouth coordinates. */
export const DOT_MOUTH: Record<CharacterState, Arrangement> = {
  idle: [[-13, -2, 0.8], [-6.5, 2, 0.9], [0, 3.4, 0.95], [6.5, 2, 0.9], [13, -2, 0.8]],
  happy: [[-15, -5, 1], [-8, 3, 1.05], [0, 6, 1.1], [8, 3, 1.05], [15, -5, 1]],
  waiting: [[-12, 1, 0.75], [-6, 1, 0.75], [0, 1, 0.75], [6, 1, 0.75], [12, 1, 0.75]],
  working: [[-11, 1, 0.75], [-5.5, 1, 0.75], [0, 1, 0.75], [5.5, 1, 0.75], [11, 1, 0.75]],
  thinking: [[0, 0, 0.8], [0, 0, 0.7], [0, 0, 0.6], [0, 0, 0], [0, 0, 0]],
  speaking: [[-12, 0, 0.85], [-6, 0, 0.9], [0, 0, 0.95], [6, 0, 0.9], [12, 0, 0.85]],
  listening: [[-10, 1, 0.8], [-5, 2, 0.85], [0, 2.6, 0.9], [5, 2, 0.85], [10, 1, 0.8]],
  sleeping: [[0, 0, 0], [0, 0, 0], [-3, 0, 0.6], [1, -1, 0.5], [5, -2, 0.42]],
  euphoric: [[-17, -7, 1.15], [-9.5, 4, 1.25], [0, 8, 1.35], [9.5, 4, 1.25], [17, -7, 1.15]],
};

/** Same eight-point cubic contour as Muse on the web. */
function blobPath(wobble: number[]): string {
  const pts = wobble.map((w, i) => { const a = Math.PI * 2 * i / wobble.length - Math.PI / 2; return [50 + 30 * (1 + w) * Math.cos(a), 52 + 30 * (1 + w) * Math.sin(a)]; });
  const f = (v: number) => v.toFixed(2);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[(i + 7) % 8], p1 = pts[i], p2 = pts[(i + 1) % 8], p3 = pts[(i + 2) % 8];
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d} Z`;
}
export const BLOBS = [blobPath([0.02, -0.04, 0.05, -0.02, 0.04, -0.05, 0.03, -0.03]), blobPath([-0.05, 0.04, -0.02, 0.06, -0.04, 0.03, -0.05, 0.04]), blobPath([0.05, 0.01, -0.05, 0.02, 0.06, -0.02, -0.03, 0.05])];

/** Human-like blinking, as on the web (web/src/lib/characterMotion.ts): log-normal intervals, sometimes twice. */
export function blinkPlan(rand: () => number = Math.random): { delay: number; duration: number; double: boolean } {
  const u = Math.max(1e-6, rand()), w = rand();
  const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
  const delay = Math.min(9000, Math.max(1200, Math.exp(Math.log(3400) + 0.38 * normal)));
  return { delay: Math.round(delay), duration: Math.round(110 + rand() * 50), double: rand() < 0.15 };
}

/** A sine sampled for native interpolation: phase 0→1 to a smooth 0→1→0 swing (no corner at the turns). */
export const SWING_IN = Array.from({ length: 13 }, (_, i) => i / 12);
export const SWING_OUT = SWING_IN.map((p) => 0.5 - 0.5 * Math.cos(2 * Math.PI * p));
