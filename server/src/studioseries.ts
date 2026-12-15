import type { StudioStory } from "./videostudio.js";
import { MAX_CLIPS, MAX_PROJECT_SECONDS, MAX_SHOTS, type StudioClip, type StudioMarker } from "./studioclips.js";
import { platformSpecs, studioPlatforms, type StudioPlatform } from "./studioplatforms.js";
import { validBeats, type StudioLook, type StudioTransition, type StudioTextStyle } from "./studiopresets.js";
import { validCaptions, type StudioCaption } from "./studiocaptions.js";

type Direction = {
  look: StudioLook;
  transition: StudioTransition;
  text: StudioTextStyle;
  every: number;
  span: number;
  gain: number;
  brief: string;
};
export const directions = {
  vlog: [
    "warm",
    "fade",
    "lower-third",
    5,
    5,
    0.25,
    "Open on a personal moment, establish the place, keep dialogue, reveal a change.",
  ],
  douyin: [
    "neutral",
    "zoom-through",
    "letters",
    3,
    1.3,
    0.52,
    "Show the payoff first. Match two gestures, then reveal how it was done.",
  ],
  cinema: ["cine", "fade-black", "mask", 6, 4, 0.35, "Establish space, move closer to the action and hold the final image."],
  luxe: [
    "neutral",
    "blur-dissolve",
    "mask",
    4,
    5,
    0.23,
    "Alternate negative space and texture. One product detail per shot.",
  ],
  industriel: [
    "cine",
    "wipe-bars",
    "words",
    4,
    2.4,
    0.4,
    "Follow the material, cut on machinery, reveal the finished object.",
  ],
  documentaire: [
    "neutral",
    "fade",
    "lower-third",
    8,
    8,
    0.18,
    "Preserve testimony, context, room tone and factual chronology.",
  ],
  urbain: [
    "warm",
    "glitch",
    "letters",
    3,
    1.8,
    0.46,
    "Match a movement between locations. Save the strongest reveal for the drop.",
  ],
  voyage: [
    "warm",
    "slide-right",
    "mask",
    4,
    3.2,
    0.36,
    "Arrival, discovery, encounter, departure. Establish each location.",
  ],
  tutoriel: ["neutral", "slide-up", "words", 6, 7, 0.16, "Show the outcome, steps in order, and a verifiable final check."],
  manifeste: [
    "soft-bw",
    "dissolve-noise",
    "words",
    5,
    3,
    0.32,
    "Alternate faces, actions and evidence. End with the brand promise.",
  ],
} as const;
export type DirectionId = keyof typeof directions;
function direction(id: DirectionId): Direction {
  const [look, transition, text, every, span, gain, brief] = directions[id];
  return { look, transition, text, every, span, gain, brief };
}
export interface Select {
  media: string;
  from: number;
  to: number;
  text?: string;
  sound?: "voice" | "room" | "silent";
  focus?: { x: number; y: number };
  captions?: StudioCaption[];
  chapter?: boolean;
  sfx?: { path: string; seconds: number; volume?: number };
}
export interface Episode {
  title: string;
  direction: DirectionId;
  platforms: StudioPlatform[];
  shots: Select[];
  finish?: "produced" | "direct";
  music?: { path: string; seconds: number; bpm?: number; beats?: number[] };
}
export interface Draft {
  episode: number;
  chapter: number;
  start: number;
  duration: number;
  story: StudioStory;
}
const video = /^uploads\/[^/\\]{1,180}\.(mp4|mov|webm)$/i;
const sound = /^(uploads|audio)\/[^/\\]{1,180}\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
const finite = (n: unknown, min: number, max: number) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
const precise = (n: number) => Math.round(n * 1e6) / 1e6;
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}

/** All time ranges are half-open. Voice and room audio keep exact source timing.
 * Only silent inserts may be shortened. Never speed up dialogue to hit a cut. */
export function compileSeries(episodes: Episode[]) {
  check(Array.isArray(episodes) && episodes.length > 0 && episodes.length <= 20, "Supply 1–20 episodes.");
  const drafts: Draft[] = [],
    warnings = new Set<string>(),
    seen = new Map<string, number>();
  const styles = new Set<string>();
  for (const [index, ep] of episodes.entries()) {
    const n = index + 1;
    check(
      ep &&
        typeof ep.title === "string" &&
        ep.title.trim() &&
        ep.title.length <= 78 &&
        typeof ep.direction === "string" &&
        Object.hasOwn(directions, ep.direction),
      "Invalid title or direction.",
    );
    check(
      Array.isArray(ep.platforms) &&
        ep.platforms.length &&
        ep.platforms.every((p) => studioPlatforms.includes(p)) &&
        new Set(ep.platforms).size === ep.platforms.length,
      "Choose distinct Studio platforms.",
    );
    check(Array.isArray(ep.shots) && ep.shots.length > 0 && ep.shots.length <= 600, "Supply 1–600 selects per episode.");
    const style = direction(ep.direction),
      music = ep.music;
    check(ep.finish === undefined || ep.finish === "direct" || ep.finish === "produced", "Choose produced or direct sound.");
    const produced = ep.finish !== "direct";
    check(produced || !music, "Choose either direct sound or a soundtrack.");
    const bpm = music?.bpm;
    if (styles.has(ep.direction)) warnings.add("Repeated direction: " + ep.direction);
    styles.add(ep.direction);
    if (music !== undefined) {
      check(
        music && typeof music.path === "string" && sound.test(music.path) && finite(music.seconds, 0.5, 86400),
        "Invalid soundtrack.",
      );
      check(
        validBeats(music.beats) &&
          (!music.beats || (music.beats.length > 0 && music.beats.at(-1)! <= music.seconds)) &&
          (music.bpm === undefined || finite(music.bpm, 30, 300)) &&
          !(music.beats && music.bpm),
        "Give measured beats or fixed BPM, never both.",
      );
    }
    const selects: Select[] = [];
    for (const s of ep.shots) {
      check(s && finite(s.from, 0, 86400) && finite(s.to, s.from + 0.5, 86400), "Check source in/out times.");
      const length = precise(s.to - s.from);
      check(validCaptions(s.captions, length), "Check source captions.");
      if (length <= 60 || (s.sound === "silent" && !s.captions?.length)) {
        selects.push(s);
        continue;
      }
      // Use equal sections so the final slice is never a sub-frame sliver.
      const count = Math.ceil(length / 60);
      check(selects.length + count <= 600, "Break this long source into smaller episodes.");
      for (let j = 0; j < count; j++) {
        const left = precise((j * length) / count),
          right = precise(((j + 1) * length) / count);
        const cues = s.captions
          ?.filter((c) => c.start < right && c.end > left)
          .map((c) => ({
            start: precise(Math.max(c.start, left) - left),
            end: precise(Math.min(c.end, right) - left),
            text: c.text,
          }));
        selects.push({
          ...s,
          from: precise(s.from + left),
          to: precise(s.from + right),
          captions: cues,
          ...(j ? { chapter: false, sfx: undefined, text: undefined } : {}),
        });
      }
    }
    check(selects.length <= 600, "Too many segments in one episode.");
    const parts: {
      start: number;
      duration: number;
      scenes: StudioStory["scenes"];
      clips: StudioClip[];
      captions: StudioCaption[];
      markers: StudioMarker[];
    }[] = [];
    let elapsed = 0;
    for (const [i, s] of selects.entries()) {
      const at = "Episode " + n + ", shot " + (i + 1);
      check(
        s &&
          typeof s.media === "string" &&
          video.test(s.media) &&
          finite(s.from, 0, 86400) &&
          finite(s.to, s.from + 0.5, 86400) &&
          (s.to - s.from <= 60.000001 || s.sound === "silent"),
        at + ": use an uploaded video range of at least 0.5 seconds.",
      );
      check(
        (s.sound === undefined || ["voice", "room", "silent"].includes(s.sound)) &&
          (s.text === undefined || (typeof s.text === "string" && s.text.length <= 300)) &&
          (s.chapter === undefined || typeof s.chapter === "boolean") &&
          (s.focus === undefined || (s.focus && finite(s.focus.x, 0, 1) && finite(s.focus.y, 0, 1))),
        at + ": check sound, focus, title or chapter.",
      );
      const fx = s.sfx,
        silent = s.sound === "silent";
      check(
        fx === undefined ||
          (fx &&
            typeof fx.path === "string" &&
            sound.test(fx.path) &&
            finite(fx.seconds, 0.05, 30) &&
            (fx.volume === undefined || finite(fx.volume, 0, 1))),
        at + ": invalid sound effect.",
      );
      const key = JSON.stringify([s.media, s.from, s.to]);
      if (seen.has(key)) warnings.add(at + " reuses a range from episode " + seen.get(key));
      seen.set(key, n);
      let length = precise(s.to - s.from);
      if (silent && !s.captions?.length) {
        const target = Math.min(style.span, length);
        const limit = elapsed + length;
        let end = elapsed + target;
        if (bpm) {
          const beat = 60 / bpm;
          const snapped = Math.min(Math.round(end / beat), Math.floor((limit + 1e-8) / beat)) * beat;
          if (snapped >= elapsed + 0.5 && Math.abs(snapped - end) <= 0.5) end = snapped;
        } else if (music?.beats) {
          const near = music.beats.filter((b) => b >= elapsed + 0.5 && b <= limit && Math.abs(b - end) <= 0.45);
          if (near.length) end = near.sort((a, b) => Math.abs(a - end) - Math.abs(b - end))[0];
        }
        length = precise(end - elapsed);
      }
      check(validCaptions(s.captions, length), at + ": captions must fit this shot, measured from its start.");
      let part = parts.at(-1);
      const needed = Number(!silent) + Number(!!fx) + Number(!!music);
      if (
        !part ||
        s.chapter ||
        part.duration + length > MAX_PROJECT_SECONDS - 1e-6 ||
        part.scenes.length >= MAX_SHOTS ||
        part.clips.length + needed > MAX_CLIPS ||
        part.captions.length + (s.captions?.length ?? 0) > 240
      ) {
        part = { start: elapsed, duration: 0, scenes: [], clips: [], captions: [], markers: [] };
        parts.push(part);
      }
      const start = part.duration;
      const titleText = s.text?.trim() || (produced && !i ? ep.title.trim() : "");
      part.scenes.push({
        style: "capture",
        text: titleText,
        seconds: length,
        media: s.media,
        mediaIn: s.from,
        ...(s.focus ? { focus: s.focus } : {}),
        ...(titleText ? { textStyle: style.text } : {}),
        ...(start && ((produced && part.scenes.length === 1) || i % style.every === 0)
          ? { transition: style.transition }
          : {}),
      });
      if (start) part.markers.push({ t: start });
      if (!silent)
        part.clips.push({
          kind: "audio",
          id: "take-" + i,
          name: s.sound === "room" ? "Ambience" : "Voice",
          path: s.media,
          start,
          inPoint: s.from,
          outPoint: s.to,
          volume: s.sound === "room" ? 0.35 : 1,
        });
      if (fx)
        part.clips.push({
          kind: "audio",
          id: "fx-" + i,
          name: "SFX",
          path: fx.path,
          start,
          inPoint: 0,
          outPoint: Math.min(length, fx.seconds),
          volume: fx.volume ?? 0.35,
        });
      for (const cue of s.captions ?? [])
        part.captions.push({ text: cue.text, start: precise(start + cue.start), end: precise(start + cue.end) });
      part.duration = precise(start + length);
      elapsed = precise(elapsed + length);
    }
    check(!music || music.seconds >= elapsed, "Episode " + n + ": soundtrack shorter than edit (" + elapsed + "s).");
    check(drafts.length + parts.length * ep.platforms.length <= 60, "Split into batches of at most 60 drafts.");
    for (const platform of ep.platforms) {
      const spec = platformSpecs[platform];
      if (spec.maxSeconds && elapsed > spec.maxSeconds)
        warnings.add("Episode " + n + ": shorten for " + platform + " (" + elapsed + "s).");
      for (const [k, p] of parts.entries()) {
        const clips = [...p.clips];
        if (music)
          clips.push({
            kind: "audio",
            id: "score",
            name: "Music",
            path: music.path,
            start: 0,
            inPoint: p.start,
            outPoint: precise(p.start + p.duration),
            volume: clips.some((c) => c.name === "Voice") ? Math.max(0.35, style.gain) : 0.82,
          });
        const beats = music?.beats?.filter((b) => b >= p.start && b < p.start + p.duration).map((b) => precise(b - p.start));
        const title = ep.title.trim() + " · " + platform + (parts.length > 1 ? " · " + (k + 1) + "/" + parts.length : "");
        const story: StudioStory = {
          title,
          platform,
          aspect: spec.aspect,
          scenes: p.scenes,
          clips,
          captions: p.captions,
          markers: p.markers,
          audio: "",
          offset: 0,
          muted: false,
          look: style.look,
          ...(produced
            ? {
                effects: [
                  { id: "vignette" as const, amount: style.every <= 3 ? 0.33 : 0.19, seed: n },
                  {
                    id: style.every <= 3 ? ("chroma" as const) : ("grain" as const),
                    amount: style.every <= 3 ? 0.09 : 0.075,
                    seed: k + 1,
                  },
                ],
              }
            : {}),
          captionStyle: style.every <= 3 ? "contrast" : "editorial",
          ...(beats?.length ? { beats } : {}),
          ...(music ? { ducking: { db: 12, tracks: clips.filter((c) => c.name !== "Voice").map((c) => c.id) } } : {}),
        };
        drafts.push({ episode: n, chapter: k + 1, start: p.start, duration: p.duration, story });
      }
    }
  }
  return { drafts, warnings: [...warnings] };
}
