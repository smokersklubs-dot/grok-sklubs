/**
 * Export presets of the video studio, one per platform: picture size, frame rate, bitrate, loudness, the zones
 * of the picture that the platform's own buttons and texts cover, and the usual length limit of a short video.
 * The table is the single place to update when a platform changes. It is read by the editor (guides, checks,
 * animated captions), by the server (validation) and by the Linux export (studiomp4.ts, render.py).
 *
 * The covered zones were measured by the team as shares of the frame on the current phone apps (portrait
 * screenshots of each feed, December 2026) and rounded up to keep a margin; they are guides, not exact pixels.
 *
 * This module must not import anything at run time (the export runs it in a headless browser).
 */
export const studioPlatforms = ["tiktok", "reels", "shorts", "youtube", "square", "portrait"] as const;
export type StudioPlatform = (typeof studioPlatforms)[number];
export const studioAspects = ["vertical", "wide", "square", "portrait"] as const;
export type StudioAspect = (typeof studioAspects)[number];
export const validStudioAspect = (value: unknown): value is StudioAspect => studioAspects.includes(value as StudioAspect);

/** Shares of the frame covered by the platform's interface, from each edge (0–1). */
export interface StudioSafeArea { top: number; bottom: number; left: number; right: number }
export interface StudioPlatformSpec {
  aspect: StudioAspect;
  width: number;
  height: number;
  fps: number;
  /** Target video bitrate in kb/s (H.264 High). */
  videoKbps: number;
  audioKbps: number;
  /** Integrated loudness (LUFS) and true peak (dBTP) of the export. */
  loudness: number;
  truePeak: number;
  safe: StudioSafeArea;
  /** Seconds after which a short video usually goes past the platform's limit (a warning only), or null. */
  maxSeconds: number | null;
  /** Length of a transition when none is set on the shot (seconds). */
  transition: number;
}

const vertical = { aspect: "vertical", width: 1080, height: 1920, fps: 30, audioKbps: 192, loudness: -14, truePeak: -1, transition: 0.3 } as const;
export const platformSpecs: Record<StudioPlatform, StudioPlatformSpec> = {
  tiktok: { ...vertical, videoKbps: 10000, maxSeconds: 600, safe: { top: 0.09, bottom: 0.2, left: 0.05, right: 0.15 } },
  reels: { ...vertical, videoKbps: 9000, maxSeconds: 180, safe: { top: 0.08, bottom: 0.22, left: 0.05, right: 0.14 } },
  shorts: { ...vertical, videoKbps: 12000, maxSeconds: 180, safe: { top: 0.08, bottom: 0.2, left: 0.05, right: 0.15 } },
  youtube: { aspect: "wide", width: 1920, height: 1080, fps: 30, videoKbps: 12000, audioKbps: 192, loudness: -14, truePeak: -1,
    maxSeconds: null, transition: 0.6, safe: { top: 0.05, bottom: 0.12, left: 0.04, right: 0.04 } },
  square: { aspect: "square", width: 1080, height: 1080, fps: 30, videoKbps: 8000, audioKbps: 192, loudness: -14, truePeak: -1,
    maxSeconds: null, transition: 0.3, safe: { top: 0.05, bottom: 0.1, left: 0.05, right: 0.05 } },
  // Generic 4:5 portrait output (not a promise of a particular network’s upload limits).
  portrait: { aspect: "portrait", width: 1080, height: 1350, fps: 30, videoKbps: 9000, audioKbps: 192, loudness: -14, truePeak: -1,
    maxSeconds: null, transition: 0.3, safe: { top: 0.05, bottom: 0.06, left: 0.06, right: 0.06 } },
};

/** The margins kept free when no platform is chosen (titles and captions never touch the edge). */
export const defaultSafeArea: StudioSafeArea = { top: 0.05, bottom: 0.06, left: 0.06, right: 0.06 };

export const validPlatform = (value: unknown): value is StudioPlatform | undefined =>
  value === undefined || studioPlatforms.includes(value as StudioPlatform);

/** The covered zones of a project's platform, or the default margins. */
export const safeAreaOf = (platform: StudioPlatform | undefined): StudioSafeArea =>
  platform ? platformSpecs[platform].safe : defaultSafeArea;

/** The platforms' own names, for the chat message and the file name of a multi-platform export. */
export const platformNames: Record<StudioPlatform, string> = {
  tiktok: "TikTok", reels: "Instagram Reels", shorts: "YouTube Shorts", youtube: "YouTube", square: "Carré 1×1", portrait: "Portrait 4×5",
};

/**
 * How a project fits a platform of another picture format: the same format, reframed on the centre (the edges are
 * cut), or strongly reframed (between vertical and wide, more than half of the picture is cut).
 */
export type StudioFraming = "same" | "reframe" | "strong";
export function framingFor(aspect: string, platform: StudioPlatform): StudioFraming {
  const target = platformSpecs[platform].aspect;
  if (aspect === target) return "same";
  return ((aspect === "vertical" || aspect === "portrait") && target === "wide") || (aspect === "wide" && (target === "vertical" || target === "portrait")) ? "strong" : "reframe";
}
