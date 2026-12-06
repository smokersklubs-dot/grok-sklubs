/**
 * Bot-assisted montage: the extra arguments of video_studio_create / video_studio_update that let a bot cut a film
 * from rushes on the beat of its soundtrack with the premium presets, and the « direction » that picks tasteful
 * presets per shot when the bot does not choose each one itself.
 */
import {
  snapCutsToBeats, studioBeatsSchema, studioLookSchema, studioShotPresetSchema, validBeats,
  type StudioCamera, type StudioLook, type StudioShotPresets, type StudioTextStyle, type StudioTransition,
} from "./studiopresets.js";

export const studioDirections = ["calm", "dynamic", "documentary"] as const;
export type StudioDirection = (typeof studioDirections)[number];

/** Properties added to the tool schemas (the scene ones are merged into each scene item). */
export const montageProperties = {
  look: studioLookSchema,
  beats: studioBeatsSchema,
  cut_on_beats: { type: "boolean", description: "Move every cut between shots onto the nearest beat of `beats` (shots stay at least 0.5 s). Use with a soundtrack analysed by video_studio_audio_rhythm." },
  direction: { type: "string", enum: [...studioDirections], description: "Fill the presets you did not set yourself, shot by shot: calm (dissolves, slow Ken Burns, masked titles, warm look), dynamic (straight cuts with whips and glides, push-ins, word-by-word titles, cinema look), documentary (dips and dissolves, Ken Burns, lower-third titles). Video rushes are reframed to fill the format." },
} as const;
export const montageSceneProperties = studioShotPresetSchema;

type SceneLike = StudioShotPresets & { media?: string; seconds: number; text?: string };
const still = /\.(png|jpe?g|webp|gif)$/i;
const moving = /\.(mp4|webm|mov)$/i;

/** Presets chosen per shot for a direction; a value the bot set itself is always kept. */
export function directScenes<T extends SceneLike>(scenes: T[], direction: StudioDirection): T[] {
  return scenes.map((scene, i) => {
    const media = scene.media ?? "";
    const transition: StudioTransition | undefined = i === 0 ? undefined
      : direction === "calm" ? "fade"
        : direction === "documentary" ? (i % 4 === 0 ? "fade-black" : "fade")
          : i % 3 === 0 ? "blur" : i % 3 === 2 ? "slide" : undefined;
    const camera: StudioCamera | undefined = !still.test(media) ? undefined
      : direction === "dynamic" ? "push-in" : i % 2 ? "push-in" : "ken-burns";
    const textStyle: StudioTextStyle | undefined = !scene.text?.trim() ? undefined
      : direction === "documentary" ? (i === 0 ? "mask" : "lower-third")
        : direction === "calm" ? (i === 0 ? "words" : "mask")
          : i % 2 ? "letters" : "words";
    return {
      ...scene,
      ...(scene.transition === undefined && transition ? { transition } : {}),
      ...(scene.camera === undefined && camera ? { camera } : {}),
      ...(scene.textStyle === undefined && textStyle ? { textStyle } : {}),
      ...(scene.focus === undefined && moving.test(media) ? { focus: { x: 0.5, y: 0.45 } } : {}),
    };
  });
}
const directionLook: Record<StudioDirection, StudioLook> = { calm: "warm", dynamic: "cine", documentary: "neutral" };

/**
 * The story fields a bot's montage arguments produce: the direction's presets, then the cuts moved onto the beats.
 * Returns the scenes untouched when nothing was asked.
 */
export function montageArgs<T extends SceneLike>(args: Record<string, unknown>, scenes: T[] | null, offset = 0) {
  if (!scenes) return { scenes, look: args.look };
  const direction = studioDirections.find(d => d === args.direction);
  let next = direction ? directScenes(scenes, direction) : scenes;
  if (args.cut_on_beats === true && validBeats(args.beats) && args.beats?.length) next = snapCutsToBeats(next, args.beats, offset);
  return { scenes: next, look: args.look ?? (direction ? directionLook[direction] : undefined) };
}
