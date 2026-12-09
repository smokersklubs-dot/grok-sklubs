/**
 * Premium presets of the video studio: how a shot enters (transition), how the camera moves on a still,
 * how its title animates, where its subject sits once reframed, and the colour look of the whole film.
 * Every field is optional: a project saved without them renders exactly as before.
 * The drawing itself is in web/src/lib/studioPresets.ts (the same code runs in the preview and in the export).
 */
import type { StudioTrack } from "./studioreframe.js";

export const studioTransitions = ["fade", "fade-black", "slide", "zoom", "blur", "fade-white", "slide-right", "slide-up", "slide-down", "zoom-out", "blur-dissolve",
  // Stylised transitions (studioeffects.ts stylizedTransitions, drawn by web/src/lib/studioStylized.ts).
  "wipe-circle", "wipe-diamond", "wipe-bars", "dissolve-noise", "glitch", "flash", "fold", "zoom-through", "pixelate", "ripple", "strips", "sweep", "soft-reveal"] as const;
export const studioCameras = ["ken-burns", "push-in", "parallax"] as const;
export const studioTextStyles = ["words", "mask", "letters", "lower-third"] as const;
export const studioLooks = ["neutral", "warm", "cine", "soft-bw"] as const;

export type StudioTransition = (typeof studioTransitions)[number];
export type StudioCamera = (typeof studioCameras)[number];
export type StudioTextStyle = (typeof studioTextStyles)[number];
export type StudioLook = (typeof studioLooks)[number];
/** Where the subject is in the picture, from the top-left corner (0–1 on each axis). */
export interface StudioFocus { x: number; y: number }

export interface StudioShotPresets {
  transition?: StudioTransition;
  camera?: StudioCamera;
  textStyle?: StudioTextStyle;
  focus?: StudioFocus;
  /** Seconds skipped at the start of a video shot (trimmed from its left edge, or the second half of a split). */
  mediaIn?: number;
  /** Subject following of a video shot (studioreframe.ts), checked and copied by videostudio.ts storyFor. */
  track?: StudioTrack;
}

export const MAX_BEATS = 600;
const among = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T);
const unit = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

export function validShotPresets(scene: Record<string, unknown>): boolean {
  const focus = scene.focus as StudioFocus | undefined;
  return (scene.transition === undefined || among(studioTransitions, scene.transition)) &&
    (scene.camera === undefined || among(studioCameras, scene.camera)) &&
    (scene.textStyle === undefined || among(studioTextStyles, scene.textStyle)) &&
    (focus === undefined || (!!focus && typeof focus === "object" && unit(focus.x) && unit(focus.y))) &&
    (scene.mediaIn === undefined || (typeof scene.mediaIn === "number" && Number.isFinite(scene.mediaIn) &&
      scene.mediaIn >= 0 && scene.mediaIn <= 86400));
}

/** Only the preset fields that are set, in a fixed order (so a legacy shot stays byte-identical). */
export function shotPresets(scene: StudioShotPresets): StudioShotPresets {
  return {
    ...(scene.transition ? { transition: scene.transition } : {}),
    ...(scene.camera ? { camera: scene.camera } : {}),
    ...(scene.textStyle ? { textStyle: scene.textStyle } : {}),
    ...(scene.focus ? { focus: { x: scene.focus.x, y: scene.focus.y } } : {}),
    ...(scene.mediaIn ? { mediaIn: scene.mediaIn } : {}),
  };
}

export const validLook = (value: unknown): value is StudioLook | undefined => value === undefined || among(studioLooks, value);

/** Beat positions in seconds of the soundtrack file, ascending (the timeline shows them at offset + beat). */
export function validBeats(value: unknown): value is number[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > MAX_BEATS) return false;
  let last = -1;
  for (const beat of value) {
    if (typeof beat !== "number" || !Number.isFinite(beat) || beat < 0 || beat > 86400 || beat <= last) return false;
    last = beat;
  }
  return true;
}

/**
 * Move each cut between shots onto the nearest beat (timeline seconds), keeping every shot at least half a second.
 * Used when a bot asks to cut on the beat; the user can still trim each shot afterwards.
 */
export function snapCutsToBeats<T extends { seconds: number }>(scenes: T[], beats: number[], offset: number): T[] {
  const marks = beats.map(beat => offset + beat).filter(t => t > 0);
  if (!marks.length || scenes.length < 2) return scenes;
  const cuts: number[] = [];
  let at = 0;
  for (const scene of scenes.slice(0, -1)) { at += scene.seconds; cuts.push(at); }
  const total = at + scenes.at(-1)!.seconds;
  let previous = 0;
  const snapped = cuts.map((cut, i) => {
    const room = total - 0.5 * (cuts.length - i);
    const options = marks.filter(t => t >= previous + 0.5 && t <= room);
    const best = options.reduce<number | null>((pick, t) => pick === null || Math.abs(t - cut) < Math.abs(pick - cut) ? t : pick, null);
    previous = best !== null && Math.abs(best - cut) <= 1.5 ? best : Math.max(previous + 0.5, Math.min(cut, room));
    return previous;
  });
  const bounds = [0, ...snapped, total];
  return scenes.map((scene, i) => ({ ...scene, seconds: Math.round((bounds[i + 1] - bounds[i]) * 1000) / 1000 }));
}

const described = <T extends string>(list: readonly T[], description: string) => ({ type: "string", enum: [...list], description });
/** Extra per-shot properties of the bot tools (video_studio_create / video_studio_update). */
export const studioShotPresetSchema = {
  transition: described(studioTransitions, "How this shot enters from the previous one: fade (cross-dissolve), fade-black (dip to black), fade-white (dip to white), slide (push from the right), slide-right / slide-up / slide-down (push in that direction), zoom (scale through), zoom-out (pull back), blur (fast whip with light motion blur), blur-dissolve (soft dissolve through a blur); stylised: wipe-circle, wipe-diamond, wipe-bars (shape wipes), dissolve-noise (liquid dissolve), glitch (short block-noise burst), flash (light flash), fold (page fold), zoom-through (radial zoom blur), pixelate, ripple, strips (slices slide), sweep (linear reveal), soft-reveal (feathered reveal). Omit for a straight cut. Use cuts for fast rhythm, fades for calm moments."),
  camera: described(studioCameras, "Camera move on a still image: ken-burns (slow pan and zoom), push-in (gentle move towards the subject), parallax (sharp picture floating over a soft backdrop — best when the image orientation differs from the video format)."),
  textStyle: described(studioTextStyles, "Animation of the shot title: words (word by word), mask (lines rise from behind a mask), letters (staggered letters), lower-third (elegant name/caption bar near the bottom)."),
  focus: {
    type: "object", additionalProperties: false, required: ["x", "y"],
    description: "Where the subject is in the picture (0–1 from the top-left). Reframing to 9:16, 1:1 or 16:9 keeps it in view.",
    properties: { x: { type: "number", minimum: 0, maximum: 1 }, y: { type: "number", minimum: 0, maximum: 1 } },
  },
  mediaIn: { type: "number", minimum: 0, description: "Seconds to skip at the start of a video shot (its in-point in the rush)." },
} as const;

export const studioLookSchema = described(studioLooks, "Colour look of the whole film: neutral, warm, cine (contrasted cinema), soft-bw (soft black and white). Same look in preview and export.");
export const studioBeatsSchema = {
  type: "array", maxItems: MAX_BEATS, items: { type: "number", minimum: 0 },
  description: "Beat positions in seconds of the soundtrack file, as returned by video_studio_audio_rhythm. Shown on the timeline so cuts snap to them.",
} as const;
