import { clipLength, sourceAt, type StudioClip, type StudioMarker } from "../../../server/src/studioclips.ts";
import { platformSpecs, validPlatform, type StudioPlatform } from "../../../server/src/studioplatforms.ts";
import { validWords, validWordStyle, type StudioWord, type StudioWordStyle } from "../../../server/src/studiowords.ts";
import { validDucking, type StudioDucking } from "../../../server/src/studioducking.ts";
import { validBrand, validLayers, type StudioBrand, type StudioLayer } from "../../../server/src/studiolayers.ts";
import { validEffects, type StudioEffect } from "../../../server/src/studioeffects.ts";
import { drawLayers } from "./studioLayers.ts";
import { applyEffects } from "./studioEffects.ts";
import { compositeStylized, isStylized } from "./studioStylized.ts";
import { drawWordCaptions } from "./studioWordCaptions.ts";
import { frameClip, keyBackground } from "./studioComposite.ts";
import { zoomAt } from "./studioClipZoom.ts";
import type { StudioTechnique } from "../../../server/src/studiotechniques";
import type { StudioCaption } from "../../../server/src/studiocaptions";
import type { StudioMotion } from "../../../server/src/studiomotion";
import type { StudioShotPresets, StudioLook } from "../../../server/src/studiopresets";
import { posterTitle } from "./studioAmethyst.ts";
import { drawTechnique, kineticTitle, techniqueColors, techniqueLabels } from "./studioTechniques.ts";
import { applyLook, compositeTransition, drawCamera, drawKineticTitle, ease, exitAlpha, scrim, seedOf, surface, trackAt, transitionAt, validBeatList, validLookId, validPresets } from "./studioPresets.ts";

import type { StudioCaptionStyle, StudioMix } from "../../../server/src/studioproductionsettings";

import type { RoughReview } from "../../../server/src/studioroughcut";
import type { StudioPlan } from "../../../server/src/studioplan";
import type { StudioCutaway } from "../../../server/src/studiocutaways";
import type { StudioPace } from "../../../server/src/studiopacing";

export type Style = "editorial" | "draw" | "diagram" | "type" | "capture";
export interface SpeechTake { speaker: string; text: string; voice: string; path: string }
export interface Scene extends StudioShotPresets {
  technique?: StudioTechnique;
  speech?: SpeechTake;
  text: string;
  seconds: number;
  style: Style;
  media: string;
}
export interface Story {
  clips?: StudioClip[];
  captions?: StudioCaption[];
  captionStyle?: StudioCaptionStyle;
  mix?: StudioMix;
  roughCut?: RoughReview;
  motion?: StudioMotion;
  /** Colour look of the whole film (absent: the original colours). */
  look?: StudioLook;
  /** Beat positions in seconds of the soundtrack file (shown on the timeline at offset + beat; cuts snap to them). */
  beats?: number[];
  /** Markers put on the timeline (M): moments of the film, optionally named/coloured (older projects: plain seconds). */
  markers?: StudioMarker[];
  /** Export preset of a platform (size, loudness, covered zones). */
  platform?: StudioPlatform;
  /** Word timings of the speech, in seconds of the film. */
  words?: StudioWord[];
  /** Word-by-word animated captions (instead of the classic subtitles). */
  wordStyle?: StudioWordStyle;
  /** Music ducking under speech. */
  ducking?: StudioDucking;
  /** Motion layers (text, shapes, backgrounds, adjustment layers, preset groups), drawn over the picture. */
  layers?: StudioLayer[];
  /** The three brand colours used by layers and presets (@1, @2, @3). */
  brand?: StudioBrand;
  /** Looks on the whole film. */
  effects?: StudioEffect[];
  /** The plan a draft was built from, with its storyboard review (server/src/studioplan.ts). */
  plan?: StudioPlan;
  /** Cutaways over speech: where the owner's own pictures go (server/src/studiocutaways.ts). */
  cutaways?: StudioCutaway[];
  /** The pacing of a reference video, numbers only (F12). */
  pace?: StudioPace;
  title: string;
  scenes: Scene[];
  aspect: "wide" | "vertical" | "square";
  audio: string;
  offset: number;
  muted: boolean;
  /** L30: « Généré par IA » shown on every frame (preview and export), in this language. */
  aiLabel?: "fr" | "en";
}
export type Visual = HTMLImageElement | HTMLVideoElement;
export const shotDuration = (s: Story) => s.scenes.reduce((n, c) => n + c.seconds, 0);
export const duration = (s: Story) => Math.max(shotDuration(s), ...(s.clips ?? []).map(c => c.start + clipLength(c)));
/** Length of a transition when the shot sets none: the platform's (0.3 s for short videos, 0.6 s for YouTube). */
export const transitionSeconds = (s: Pick<Story, "platform">) => s.platform ? platformSpecs[s.platform].transition : undefined;
export function visualSources(s: Story): [string, string][] {
  const base = [...new Set(s.scenes.map(c => c.media).filter(Boolean))];
  return [...base.map((path): [string, string] => [path, path]),
    ...(s.clips ?? []).filter(c => c.kind === "visual").map((c): [string, string] => ["clip:" + c.id, c.path])];
}
export function visualTimes(s: Story, time: number) {
  const { scene, local, index } = locate(s, time);
  const times = new Map<string, number>();
  if (scene.media) times.set(scene.media, (scene.mediaIn ?? 0) + Math.min(local, scene.seconds));
  // During a transition the outgoing clip keeps running under the incoming shot.
  const before = s.scenes[index - 1];
  if (before?.media && transitionAt(s.scenes, index, local, transitionSeconds(s)) && !times.has(before.media))
    times.set(before.media, (before.mediaIn ?? 0) + before.seconds + local);
  for (const c of s.clips ?? [])
    if (c.kind === "visual" && time >= c.start && time < c.start + clipLength(c))
      times.set("clip:" + c.id, sourceAt(c, time));
  return times;
}
/** Playback speed of each visual source that is not at normal speed (the preview plays its video at that rate). */
export function visualRates(s: Story) {
  const rates = new Map<string, number>();
  for (const c of s.clips ?? []) if (c.kind === "visual" && c.speed) rates.set("clip:" + c.id, c.speed);
  return rates;
}
export const validUpload = (s: unknown): s is string => typeof s === "string" && /^uploads\/[^/\\]{1,180}$/.test(s);
export function validStory(s: Story): boolean {
  return (
    !!s &&
    typeof s.title === "string" &&
    ["wide", "vertical", "square"].includes(s.aspect) &&
    Array.isArray(s.scenes) &&
    s.scenes.length > 0 &&
    s.scenes.length <= 60 &&
    s.scenes.every(
      (c) =>
        c &&
        typeof c.text === "string" &&
        c.text.length <= 300 &&
        Number.isFinite(c.seconds) &&
        c.seconds >= 0.5 &&
        c.seconds <= 60 &&
        ["editorial", "draw", "diagram", "type", "capture"].includes(c.style) &&
        (c.technique === undefined || Object.hasOwn(techniqueLabels, c.technique)) &&
        validPresets(c) &&
        (c.media === "" || validUpload(c.media)) &&
        (c.speech === undefined || (!!c.speech && typeof c.speech.speaker === "string" && !!c.speech.speaker.trim() && c.speech.speaker.length <= 64 &&
          typeof c.speech.text === "string" && c.speech.text.length <= 300 && typeof c.speech.voice === "string" && c.speech.voice.length <= 120 &&
          typeof c.speech.path === "string" && /^(?:audio|uploads)\/[^/\\]{1,180}\.(wav|mp3|m4a|aac|ogg|flac|opus)$/i.test(c.speech.path))),
    ) &&
    (s.clips === undefined || Array.isArray(s.clips) && s.clips.every(c => c && Number.isFinite(c.outPoint))) &&
    duration(s) <= 300.000001 &&
    (s.audio === "" || validUpload(s.audio) || (typeof s.audio === "string" && /^audio\/[^/\\]{1,180}\.(wav|mp3|m4a|aac|ogg|flac|opus)$/i.test(s.audio))) &&
    Number.isFinite(s.offset) &&
    s.offset >= 0 &&
    s.offset <= 300 &&
    (s.aiLabel === undefined || s.aiLabel === "fr" || s.aiLabel === "en") &&
    validLookId(s.look) &&
    validPlatform(s.platform) && (!s.platform || platformSpecs[s.platform].aspect === s.aspect) &&
    validWords(s.words, duration(s)) &&
    validWordStyle(s.wordStyle) &&
    validDucking(s.ducking) &&
    validLayers(s.layers, duration(s), validEffects) && validBrand(s.brand) && validEffects(s.effects) &&
    (s.clips ?? []).every(c => c.effects === undefined || (c.kind === "visual" && validEffects(c.effects))) &&
    validBeatList(s.beats) &&
    (s.markers === undefined || Array.isArray(s.markers) && s.markers.length <= 200 && s.markers.every((m, i) => {
      const t = typeof m === "number" ? m : m && typeof m === "object" ? m.t : NaN;
      const prev = i === 0 ? -1 : typeof s.markers![i - 1] === "number" ? s.markers![i - 1] as unknown as number : s.markers![i - 1].t;
      return Number.isFinite(t) && t >= 0 && t <= 300 && t > prev &&
        (typeof m === "number" || (m.name === undefined || (typeof m.name === "string" && m.name.length <= 60 && !/[\u0000-\u001f\u007f]/.test(m.name))) &&
        (m.color === undefined || /^#[0-9a-f]{6}$/i.test(m.color)));
    }))
  );
}
let mediaSource: ((bot: string, file: string) => string) | null = null;
/** The dev gallery shows the studio with sample pictures instead of a bot's files (web/src/dev/GalleryStudio.tsx). */
export const setMediaSource = (source: ((bot: string, file: string) => string) | null) => { mediaSource = source; };
export const mediaUrl = (bot: string, file: string) => mediaSource ? mediaSource(bot, file) :
  "/api/bots/" + encodeURIComponent(bot) + "/files/view?path=" + encodeURIComponent(file);
export function locate(s: Story, time: number) {
  let start = 0;
  for (let i = 0; i < s.scenes.length; i++) {
    const scene = s.scenes[i];
    if (time < start + scene.seconds || i === s.scenes.length - 1)
      return { scene, index: i, start, local: Math.max(0, time - start) };
    start += scene.seconds;
  }
  throw new Error("Empty timeline");
}
export const styles: Style[] = ["editorial", "capture", "draw", "diagram", "type"];
export function scenesFrom(text: string, clips: string[], title: string): Scene[] {
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const timed = lines.map((l) => /^\[(\d{1,2}):(\d\d(?:\.\d{1,3})?)\]\s*(.*)$/.exec(l));
  if (timed.some(Boolean) && !timed.every(Boolean))
    throw new Error("Chaque ligne synchronisée doit commencer par [mm:ss.xx].");
  if (timed.length && timed.every(Boolean)) {
    const cues = timed.map((m) => ({ at: +m![1] * 60 + +m![2], text: m![3] }));
    const scenes: Scene[] = [];
    if (cues[0].at > 0) scenes.push({ text: "", seconds: cues[0].at, media: clips[0] ?? "", style: "editorial" });
    for (const [i, c] of cues.entries())
      scenes.push({
        text: c.text,
        seconds: Number(((cues[i + 1]?.at ?? c.at + 3) - c.at).toFixed(3)),
        style: styles[i % styles.length],
        media: clips.length ? clips[i % clips.length] : "",
      });
    return scenes;
  }
  const count = Math.max(1, lines.length, clips.length);
  return Array.from({ length: count }, (_, i) => ({
    text: lines[i] ?? (lines.length ? "" : title),
    seconds: 4,
    style: clips.length ? "capture" : styles[i % styles.length],
    media: clips.length ? clips[i % clips.length] : "",
  }));
}
const tones: Record<Style, [string, string, string]> = {
  editorial: ["#f3e9d7", "#211e26", "#e5583d"],
  draw: ["#faf4df", "#292735", "#7463ce"],
  diagram: ["#171e30", "#edf5ff", "#71d9c0"],
  type: ["#4d37a4", "#ffffff", "#edc45e"],
  capture: ["#17191e", "#f9fafb", "#bcabfa"],
};
/** After the film got shorter: words past its end are dropped and the last one is cut at the end (else the save is refused). */
export function fitWords(s: Story): Story {
  const total = duration(s);
  if (!s.words?.some(w => w.end > total)) return s;
  const words = s.words.filter(w => w.start < total - 0.01).map(w => w.end > total ? { ...w, end: total } : w);
  const { words: _old, ...rest } = s;
  return words.length ? { ...rest, words } : rest;
}

export function drawFrame(canvas: HTMLCanvasElement, story: Story, assets: Map<string, Visual>, time: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { scene, local, index } = locate(story, time),
    w = canvas.width,
    h = canvas.height;
  const [, , accent] = scene.technique ? techniqueColors(scene.technique) : tones[scene.style],
    p = Math.min(1, local / scene.seconds),
    pad = Math.round(w * 0.065);
  // A transition starts at the cut: the outgoing shot keeps playing under it, then the incoming one takes over.
  const crossing = transitionAt(story.scenes, index, local, transitionSeconds(story));
  const previous = story.scenes[index - 1];
  if (crossing) {
    const from = surface("from", w, h), to = surface("to", w, h);
    drawPicture(from.ctx, story, assets, index - 1, previous.seconds + local, w, h);
    drawPicture(to.ctx, story, assets, index, local, w, h);
    if (isStylized(crossing.kind)) compositeStylized(ctx, crossing.kind, crossing.p, from.canvas, to.canvas, w, h, seedOf(story.title + "/" + index));
    else compositeTransition(ctx, crossing.kind, crossing.p, from.canvas, to.canvas, w, h);
  } else drawPicture(ctx, story, assets, index, local, w, h);
  applyLook(ctx, story.look, w, h);
  for (const c of story.clips ?? []) {
    if (c.kind !== "visual" || c.off || time < c.start || time >= c.start + clipLength(c)) continue;
    const el = assets.get("clip:" + c.id);
    if (!el) continue;
    const sw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const sh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (!sw || !sh) continue;
    const sx = sw * (c.crop?.left ?? 0), sy = sh * (c.crop?.top ?? 0);
    const iw = sw - sx - sw * (c.crop?.right ?? 0), ih = sh - sy - sh * (c.crop?.bottom ?? 0);
    const at = sourceAt(c, time);
    const pose = clipPose(c, at);
    const fit = (c.fit === "cover" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih)) * pose.scale;
    const dw = iw * fit, dh = ih * fit, dx = (w - dw) * pose.x, dy = (h - dh) * pose.y;
    // A layer with looks is drawn on its own surface first, then changed, then laid on the picture.
    const own = c.effects?.length || c.chroma ? surface("clip-fx", w, h) : null;
    const target = own ? own.ctx : ctx;
    target.save();
    if (!own) {
      target.globalAlpha = pose.opacity;
      if (c.blend) target.globalCompositeOperation = c.blend;
    }
    frameClip(target, c, pose.rotation, dx, dy, dw, dh);
    const zoom = c.zoom ? zoomAt(c.zoom, at) : null;
    if (zoom && zoom.scale > 1.0001) {
      // A punch-in stays inside the layer's own rectangle and keeps its centre point where it was.
      target.beginPath();
      target.rect(dx, dy, dw, dh);
      target.clip();
      target.drawImage(el, sx, sy, iw, ih, dx + dw * zoom.x * (1 - zoom.scale), dy + dh * zoom.y * (1 - zoom.scale), dw * zoom.scale, dh * zoom.scale);
    } else target.drawImage(el, sx, sy, iw, ih, dx, dy, dw, dh);
    target.restore();
    if (own) {
      if (c.chroma) keyBackground(own.ctx, c.chroma, pose.rotation, dx, dy, dw, dh);
      // A film-wide texture on the isolated layer must not fill a keyed hole.
      const matte = c.effects?.length && (c.chroma || c.shape) ? surface("clip-matte", w, h) : null;
      if (matte) matte.ctx.drawImage(own.canvas, 0, 0);
      applyEffects(own.ctx, c.effects, w, h, time);
      if (matte) {
        own.ctx.save();
        own.ctx.globalCompositeOperation = "destination-in";
        own.ctx.drawImage(matte.canvas, 0, 0);
        own.ctx.restore();
      }
      ctx.save();
      if (c.blend) ctx.globalCompositeOperation = c.blend;
      ctx.globalAlpha = pose.opacity;
      ctx.drawImage(own.canvas, 0, 0);
      ctx.restore();
    }
  }
  if (crossing) drawTitle(ctx, story, assets, index - 1, previous.seconds + local, w, h, 1 - ease.inOutCubic(crossing.p * 1.6));
  drawTitle(ctx, story, assets, index, local, w, h, 1);
  if (story.layers) drawLayers(ctx, story.layers, { brand: story.brand, beats: story.beats, offset: story.offset, time }, w, h);
  if (story.effects) applyEffects(ctx, story.effects, w, h, time);
  if (story.captions === undefined) {
    ctx.fillStyle = accent;
    ctx.fillRect(pad, h * 0.95, ((w - 2 * pad) * (index + p)) / story.scenes.length, Math.max(2, h * 0.005));
  }
  if (story.wordStyle && story.words?.length) drawWordCaptions(ctx, story.words, story.wordStyle, story.platform, time, w, h);
  else {
    const subtitle = story.captions?.find(cue => cue.start <= time && time < cue.end);
    if (subtitle) drawSubtitle(ctx, subtitle.text, w, h, story.captionStyle);
  }
  if (story.aiLabel) drawAiLabel(ctx, story.aiLabel, w, h);
}

/**
 * Position, size and opacity of a picture layer at `t` seconds of its source: its own values, or, when it has
 * animation steps, a smooth glide between the steps around `t` (before the first and after the last, they hold).
 */
export function clipPose(c: StudioClip, t: number) {
  const pose = { x: c.x ?? .5, y: c.y ?? .5, scale: c.scale ?? .5, opacity: c.opacity ?? 1, rotation: c.rotation ?? 0 };
  if (!c.keys?.length) return pose;
  for (const p of ["x", "y", "scale", "opacity", "rotation"] as const) {
    const keys = c.keys.filter(k => k[p] !== undefined);
    if (!keys.length) continue;
    const after = keys.findIndex(k => k.t > t);
    if (after === 0) pose[p] = keys[0][p]!;
    else if (after < 0) pose[p] = keys[keys.length - 1][p]!;
    else {
      const a = keys[after - 1], b = keys[after], u = (t - a.t) / (b.t - a.t), eased = u * u * (3 - 2 * u);
      pose[p] = a[p]! + (b[p]! - a[p]!) * eased;
    }
  }
  return pose;
}

/** A photo or clip filling the whole frame (a camera move or a chosen subject), instead of the framed layout. */
const fullBleed = (scene: Scene, image: Visual | undefined) => !!image && !scene.technique && !!(scene.camera || scene.focus || followed(scene));
/** A shot whose subject is followed (F4): its track was made for this very rush. */
const followed = (scene: Scene) => !!scene.track?.path.length && scene.track.of === scene.media;

/** The picture of shot `index` at `local` seconds: its background, then its animation, media or drawing. */
function drawPicture(ctx: CanvasRenderingContext2D, story: Story, assets: Map<string, Visual>, index: number, local: number, w: number, h: number) {
  const scene = story.scenes[index];
  const [bg, , accent] = scene.technique ? techniqueColors(scene.technique) : tones[scene.style],
    p = Math.min(1, local / scene.seconds),
    pad = Math.round(w * 0.065);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const image = assets.get(scene.media);
  if (scene.technique) {
    drawTechnique(ctx, scene.technique, w, h, p, story.title + "/" + index + "/" + scene.text, image, !!scene.text, index);
  } else if (image && fullBleed(scene, image)) {
    const at = (scene.mediaIn ?? 0) + Math.min(local, scene.seconds), seed = seedOf(story.title + "/" + index);
    const split = followed(scene) ? scene.track!.split : undefined;
    if (split?.path.length) {
      // Split view (F4): two stacked crops of the rush, one person in each half, with a thin dark line between them.
      const top = Math.round(h / 2);
      for (const [y, height, path] of [[0, top, scene.track!.path], [top, h - top, split.path]] as const) {
        ctx.save();
        ctx.beginPath(); ctx.rect(0, y, w, height); ctx.clip();
        ctx.translate(0, y);
        drawCamera(ctx, image, w, height, scene.camera, local, scene.seconds, trackAt(path, at), seed);
        ctx.restore();
      }
      ctx.fillStyle = "rgba(8,10,14,.85)";
      ctx.fillRect(0, top - Math.max(1, Math.round(h * 0.002)), w, Math.max(2, Math.round(h * 0.004)));
    } else {
      const focus = followed(scene) ? trackAt(scene.track!.path, at) : scene.focus;
      drawCamera(ctx, image, w, h, scene.camera, local, scene.seconds, focus, seed);
    }
  } else if (image) {
    const iw = image instanceof HTMLVideoElement ? image.videoWidth : image.naturalWidth,
      ih = image instanceof HTMLVideoElement ? image.videoHeight : image.naturalHeight;
    if (iw > 0 && ih > 0) {
      const scale = Math.min((w - pad) / iw, (scene.text ? h * 0.7 : h * 0.92) / ih) * (1 + 0.035 * p),
        dw = iw * scale,
        dh = ih * scale;
      ctx.drawImage(image, (w - dw) / 2, (h * (scene.text ? 0.73 : 1) - dh) / 2, dw, dh);
    }
  } else if (story.captions === undefined || scene.text) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(3, w * 0.008);
    ctx.lineCap = "round";
    const y = h * 0.32;
    if (scene.style === "diagram") {
      for (let i = 0; i < 3; i++) {
        const x = w * (0.2 + i * 0.28);
        ctx.beginPath();
        ctx.arc(x, y, w * 0.046, 0, Math.PI * 2);
        ctx.stroke();
        if (i < 2) {
          ctx.beginPath();
          ctx.moveTo(x + w * 0.05, y);
          ctx.lineTo(x + w * 0.05 + w * 0.17 * Math.min(1, p * 2), y);
          ctx.stroke();
        }
      }
    } else if (scene.style === "draw") {
      ctx.beginPath();
      for (let i = 0; i <= Math.max(2, p * 100); i++) {
        const x = pad + ((w - 2 * pad) * i) / 100,
          y2 = y + Math.sin(i * 0.1) * h * 0.1;
        i ? ctx.lineTo(x, y2) : ctx.moveTo(x, y2);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = accent;
      ctx.save();
      ctx.translate(w * 0.75, y);
      ctx.rotate((scene.style === "type" ? -0.36 : 0.18) + p * 0.28);
      ctx.fillRect(-w * 0.14, -h * 0.13, w * 0.28, h * 0.26);
      ctx.restore();
    }
  }
}

/** The title of shot `index`: the original fade-in, or the shot's kinetic style; `fade` dims an outgoing title. */
function drawTitle(ctx: CanvasRenderingContext2D, story: Story, assets: Map<string, Visual>, index: number, local: number, w: number, h: number, fade: number) {
  if (fade <= 0) return;
  const scene = story.scenes[index];
  const [, ink, accent] = scene.technique ? techniqueColors(scene.technique) : tones[scene.style],
    p = Math.min(1, local / scene.seconds),
    pad = Math.round(w * 0.065);
  const font = Math.floor(Math.min(w * 0.07, h * 0.098));
  if (scene.technique === "amethyst" && !scene.textStyle) {
    posterTitle(ctx, scene.text, w, h, p, index, scene.seconds, fade, index === story.scenes.length - 1);
    return;
  }
  const photo = fullBleed(scene, assets.get(scene.media));
  if (photo && scene.text.trim() && scene.textStyle !== "lower-third") scrim(ctx, w, h, fade * exitAlpha(local, scene.seconds), story.captions?.length ? 0.35 : 0.5);
  if (scene.textStyle) {
    drawKineticTitle(ctx, scene.textStyle, scene.text, local, scene.seconds,
      { w, h, pad, font, raised: !!story.captions?.length }, ink, accent, photo, fade);
    return;
  }
  const fg = photo ? "#ffffff" : ink;
  ctx.fillStyle = fg;
  ctx.font = "700 " + font + "px system-ui, sans-serif";
  ctx.textBaseline = "top";
  if (scene.technique === "motion-timing") kineticTitle(ctx, scene.text, w, h, p);
  const words = scene.technique === "motion-timing" ? [] : scene.text.split(/\s+/),
    lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (line && ctx.measureText(next).width > w - 2 * pad) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown[2] += "…";
  const yText = h - shown.length * (font * 1.12) - h * 0.09;
  ctx.globalAlpha = Math.min(1, 0.4 + local * 3) * fade;
  shown.forEach((s, i) => ctx.fillText(s, pad, yText + i * font * 1.12, w - pad * 2));
  ctx.globalAlpha = 1;
}

const subtitleAppearance = {
  classic: { paper: "rgba(10,12,16,.88)", ink: "#fff", radius: 0, size: .052, weight: 700 },
  editorial: { paper: "#181c22", ink: "#fbf5e8", radius: .18, size: .048, weight: 650 },
  contrast: { paper: "#000", ink: "#fff", radius: 0, size: .06, weight: 750 },
  amber: { paper: "#33250d", ink: "#ffedb9", radius: .22, size: .05, weight: 700 },
};

function drawSubtitle(ctx: CanvasRenderingContext2D, text: string, w: number, h: number, style: StudioCaptionStyle = "classic") {
  const appearance = subtitleAppearance[style];
  const size = Math.round(Math.min(w, h) * appearance.size);
  const limit = w * .84;
  const leading = size * 1.24;
  const lines: string[] = [];
  let line = "";
  ctx.save();
  ctx.font = appearance.weight + " " + size + "px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const word of text.split(/\s+/)) {
    const next = line ? line + " " + word : word;
    if (line && ctx.measureText(next).width > limit) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  let y = h * .9 - lines.length * leading;
  for (const value of lines) {
    const box = Math.min(limit, ctx.measureText(value).width) + size * .72;
    ctx.fillStyle = appearance.paper;
    if (appearance.radius) {
      ctx.beginPath();
      ctx.roundRect((w - box) / 2, y, box, leading, size * appearance.radius);
      ctx.fill();
    } else ctx.fillRect((w - box) / 2, y, box, leading);
    ctx.fillStyle = appearance.ink;
    ctx.fillText(value, w / 2, y + leading / 2, limit);
    y += leading;
  }
  ctx.restore();
}

/** The visible « Généré par IA » mention: a small dark pill in the top-right corner, readable on any picture. */
export const AI_LABEL_TEXT = { fr: "Généré par IA", en: "AI-generated" } as const;
export function drawAiLabel(ctx: CanvasRenderingContext2D, lang: "fr" | "en", w: number, h: number) {
  const text = AI_LABEL_TEXT[lang];
  const size = Math.max(11, Math.round(Math.min(w, h) * 0.034));
  ctx.save();
  ctx.font = "600 " + size + "px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(text).width, padX = size * 0.6, bh = size * 1.7, m = Math.round(Math.min(w, h) * 0.03);
  const x = w - m - tw - padX * 2, y = m;
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = "#000000";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, tw + padX * 2, bh, bh / 2); else ctx.rect(x, y, tw + padX * 2, bh);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x + padX, y + bh / 2);
  ctx.restore();
}
