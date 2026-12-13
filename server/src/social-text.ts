/**
 * Social Studio — length counting and checks before anything is sent. The same rules run in the composer (live) and on
 * the server (before approval and again before publishing): web/src/components/social/limits.ts imports this file.
 * Pure: no Node module, no I/O.
 */
import type { Capabilities, MediaRef, PostPayload } from "./social-types.js";

const URL_RE = /https?:\/\/[^\s<>"]+/g;

/**
 * X's weighted length (docs.x.com « Counting characters »): a URL counts 23, code points in the ranges X weighs 1 are
 * Latin, punctuation and general symbols; the others (CJK, emoji…) count 2. The limit is 280.
 */
function xWeighted(text: string): number {
  let n = 0;
  const noUrls = text.replace(URL_RE, () => { n += 23; return ""; });
  for (const ch of noUrls) {
    const c = ch.codePointAt(0)!;
    const light = (c >= 0 && c <= 4351) || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247);
    n += light ? 1 : 2;
  }
  return n;
}

let segmenter: Intl.Segmenter | null = null;
function graphemes(text: string): number {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

export function countChars(text: string, counting: Capabilities["counting"]): number {
  switch (counting) {
    case "x-weighted": return xWeighted(text);
    case "graphemes": return graphemes(text);
    case "utf16": return text.length;
    default: return [...text].length;
  }
}

/** One problem found, as an i18n key the UI translates (`social.issue.<code>`) and its values. */
export interface Issue { code: string; vars?: Record<string, string | number>; blocking: boolean }

const ext = (m: MediaRef) => (m.name ?? m.url).split("?")[0].split(".").pop()?.toLowerCase() ?? "";

export function validatePost(caps: Capabilities, post: PostPayload): Issue[] {
  const out: Issue[] = [];
  const len = countChars(post.text, caps.counting);
  if (len > caps.maxChars) out.push({ code: "tooLong", vars: { n: len, max: caps.maxChars }, blocking: true });
  if (!post.text.trim() && !post.media.length && !post.link) out.push({ code: "empty", blocking: true });
  if (post.text.trim() && !caps.text && !post.media.length) out.push({ code: "noTextOnly", blocking: true });
  const images = post.media.filter((m) => m.kind === "image"), videos = post.media.filter((m) => m.kind === "video");
  if (images.length && !caps.image) out.push({ code: "noImage", blocking: true });
  if (videos.length && !caps.video) out.push({ code: "noVideo", blocking: true });
  if (post.media.length > caps.maxMedia) out.push({ code: "tooManyMedia", vars: { n: post.media.length, max: caps.maxMedia }, blocking: true });
  if (post.media.length > 1 && !caps.carousel) out.push({ code: "noCarousel", blocking: true });
  if (caps.requiresMedia === "video" && !videos.length) out.push({ code: "needsVideo", blocking: true });
  if (caps.requiresMedia === "image" && !images.length) out.push({ code: "needsImage", blocking: true });
  if (caps.requiresMedia === "any" && !post.media.length) out.push({ code: "needsMedia", blocking: true });
  if (caps.title?.required && !post.title?.trim()) out.push({ code: "needsTitle", blocking: true });
  if (caps.title && post.title && [...post.title].length > caps.title.max) out.push({ code: "titleTooLong", vars: { n: [...post.title].length, max: caps.title.max }, blocking: true });
  if (post.firstComment?.trim() && !caps.firstComment) out.push({ code: "noFirstComment", blocking: false });
  if (post.link && !caps.link) out.push({ code: "noLink", blocking: false });
  for (const m of post.media) {
    const spec = m.kind === "image" ? caps.imageSpec : caps.videoSpec;
    if (!spec) continue;
    const e = ext(m);
    if (e && !spec.formats.includes(e)) out.push({ code: "badFormat", vars: { name: m.name ?? e, formats: spec.formats.join(", ") }, blocking: true });
    if (m.bytes && m.bytes > spec.maxBytes) out.push({ code: "tooHeavy", vars: { name: m.name ?? e, max: Math.round(spec.maxBytes / 1_048_576) }, blocking: true });
    if (m.seconds && spec.maxSeconds && m.seconds > spec.maxSeconds) out.push({ code: "tooLongVideo", vars: { n: Math.round(m.seconds), max: spec.maxSeconds }, blocking: true });
    if (m.kind === "image" && !m.alt?.trim()) out.push({ code: "noAlt", vars: { name: m.name ?? e }, blocking: false });
  }
  for (const o of caps.options ?? []) {
    const v = post.options?.[o.key]?.trim();
    if (o.required && !v) out.push({ code: "needsOption", vars: { option: o.key }, blocking: true });
    if (v && o.choices && !o.choices.includes(v)) out.push({ code: "badOption", vars: { option: o.key }, blocking: true });
  }
  return out;
}
export const blocking = (issues: Issue[]) => issues.some((i) => i.blocking);
