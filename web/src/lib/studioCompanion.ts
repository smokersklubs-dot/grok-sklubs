/** The translation function (i18n `t`), passed in so these helpers stay plain functions of their inputs. */
import type { t } from "../i18n";
export type Tr = typeof t;
type Key = Parameters<typeof t>[0];
import { addCameraMoves, checkMontage, type QualityFix, type QualityKind } from "./studioQuality.ts";
import type { Story } from "./studioStory.ts";

/**
 * The companion of the video studio: the bot's character beside the montage. It never edits behind the owner's back and
 * has no engine of its own: a request becomes one ordinary message to the bot, which changes the montage with its studio
 * tools (video_studio_read / video_studio_edit / video_studio_plan, one undo step each); what the companion decides itself
 * is only the format guessed from a brief and the advice it shows (the same checks as « Vérifier avant d'exporter »).
 */

/** The film's shape guessed from the words of a brief; vertical when nothing says otherwise (Reels, TikTok, Shorts). */
export function inferAspect(brief: string): Story["aspect"] {
  const text = brief.toLocaleLowerCase();
  if (/\b(tiktok|reels?|shorts?|stories|story|vertical|9:16|snap)\b/.test(text)) return "vertical";
  if (/\b(youtube|paysage|horizontal|16:9|présentation|presentation|landscape)\b/.test(text)) return "wide";
  if (/\b(carré|carre|square|1:1|feed)\b/.test(text)) return "square";
  return "vertical";
}

/** The first message after « C'est pour quoi ? »: build a first montage in the empty project. */
export function briefMessage(tr: Tr, o: { title: string; name: string; brief: string; files: number }) {
  return tr("studio.companion.msg.brief", { title: o.title, name: o.name, brief: o.brief.trim(), files: o.files });
}

/** One request typed (or clicked) in the editor, about the open project. */
export function editMessage(tr: Tr, o: { title: string; name: string; request: string }) {
  return tr("studio.companion.msg.edit", { title: o.title, name: o.name, request: o.request.trim() });
}

/** The longest message the companion sends (the chat accepts far more; this keeps one request readable). */
export const MAX_REQUEST = 600;

/** What the companion shows by itself: a few things to look at, each with where it is and what it can do about it. */
export interface Advice {
  id: string;
  kind: QualityKind | "longShot";
  time: number;
  text: string;
  /** A fix the studio does alone (one click, undone with « Annuler »). */
  fix?: QualityFix;
  /** Otherwise a request the bot can carry out. */
  ask?: string;
}
const LONG_SHOT = 8;
const clock = (t: number) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");

export function adviceFor(tr: Tr, story: Story, limit = 3): Advice[] {
  const out: Advice[] = [];
  let at = 0;
  story.scenes.forEach((scene, i) => {
    if (scene.seconds > LONG_SHOT && !scene.media.match(/\.(mp4|mov|webm)$/i))
      out.push({ id: "long" + i, kind: "longShot", time: at, text: tr("studio.companion.advice.longShot", { n: i + 1, seconds: Math.round(scene.seconds), time: clock(at) }), ask: tr("studio.companion.ask.shorten", { n: i + 1 }) });
    at += scene.seconds;
  });
  for (const p of checkMontage(story)) {
    if (p.severity !== "warning" && p.kind !== "loudness") continue;
    if (p.kind === "slideshow" && story.scenes.length < 3) continue; // one or two shots are not a slideshow
    out.push({ id: p.kind + ":" + p.time, kind: p.kind, time: p.time, fix: p.fix, text: tr(`studio.quality.${p.kind}` as Key, { score: p.score ?? 0 }) });
  }
  return out.sort((a, b) => (a.kind === "loudness" ? 1 : 0) - (b.kind === "loudness" ? 1 : 0) || a.time - b.time).slice(0, limit);
}

/** The studio's own fixes of the quality check (shared by the check panel and the companion). */
export function applyQualityFix(story: Story, fix: QualityFix): Story {
  if (fix === "cameraMoves") return addCameraMoves(story);
  if (fix === "animatedCaptions") return story.words?.length
    ? { ...story, wordStyle: story.wordStyle ?? { look: "highlight", perLine: 3, place: "middle", ink: "#ffffff", accent: "#ffd23f" } } : story;
  return { ...story, platform: story.aspect === "wide" ? "youtube" : story.aspect === "square" ? "square" : "tiktok" };
}

/** The quick requests under the companion's box: label and the request they send. */
export const QUICK = ["shortenStart", "subtitles", "vertical", "silences", "check"] as const;
export type QuickId = (typeof QUICK)[number];
