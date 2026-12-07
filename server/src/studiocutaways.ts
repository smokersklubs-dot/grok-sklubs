/**
 * F9 — stock cutaways over the original audio, with attribution (docs/STUDIO-VIDEO.md).
 *
 * The project keeps two optional lists:
 *  - `cutaways`: the shot list. Each entry is a moment of the film that is actually said (a time, a length of 1.5 to
 *    5 s, what is said there) and a visual description to search with (« des pièces qui s'empilent », not the spoken
 *    words). An entry without a clip « needs footage »; once the owner picks a clip it points to the picture layer
 *    placed for it. Entries are sorted and never overlap.
 *  - `credits`: one entry per stock file used by a picture layer (author, source page, licence, download date). A
 *    downloaded stock file is always named `uploads/stock-<provider>-<id>.<ext>`, so a layer that shows one without a
 *    complete credit is found and the export is refused until it is fixed (missingCredits).
 *
 * A cutaway is an ordinary visual layer: silent (visual layers are never heard), so the speech under it goes on at
 * the same level; full frame (cover) or, as an option, a picture-in-picture in a corner. Preview and export draw it
 * with the same code as every other layer.
 *
 * No runtime import: the editor uses this module directly to place, swap and remove cutaways as undoable changes.
 */
import { clipLength, type StudioClip } from "./studioclips.js";

export const stockProviders = ["pexels", "pixabay"] as const;
export type StockProvider = (typeof stockProviders)[number];
export const CUTAWAY_MIN = 1.5, CUTAWAY_MAX = 5, CUTAWAY_DEFAULT = 2.5, MAX_CUTAWAYS = 40;

export interface StudioCutaway {
  id: string;
  /** Start in seconds of the film, and the wished length (1.5–5 s). */
  at: number;
  seconds: number;
  /** What to show, in plain words: what the search uses. */
  visual: string;
  /** What is said at that moment (from the transcript), so the owner sees why. */
  said?: string;
  /** The picture layer placed for this cutaway (absent: it still needs footage). */
  clip?: string;
  /** A small picture in a corner instead of the full frame. */
  pip?: true;
}
export interface StudioCredit {
  /** The stock file in the bot's library (uploads/stock-…). */
  path: string;
  provider: StockProvider;
  author: string;
  authorUrl?: string;
  /** The clip's page on the provider's site. */
  page: string;
  licence: string;
  licenceUrl: string;
  /** When it was downloaded (ms since 1970). */
  downloadedAt: number;
}

const stockFile = /^uploads\/stock-(pexels|pixabay)-[\w-]{1,40}\.(?:mp4|webm|mov|jpe?g|png)$/i;
export const isStockPath = (path: string) => stockFile.test(path);
const between = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
const text = (v: unknown, max: number): v is string => typeof v === "string" && !!v.trim() && v.length <= max;
const https = (v: unknown): v is string => {
  if (typeof v !== "string" || v.length > 500) return false;
  try { return new URL(v).protocol === "https:"; } catch { return false; }
};
const r2 = (n: number) => Math.round(n * 100) / 100;

export function validCutaways(input: unknown, duration: number): input is StudioCutaway[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || input.length > MAX_CUTAWAYS) return false;
  const ids = new Set<string>();
  let end = 0;
  for (const c of input as StudioCutaway[]) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !/^[\w-]{1,40}$/.test(c.id) || ids.has(c.id) ||
      !between(c.at, 0, duration) || !between(c.seconds, 0.2, CUTAWAY_MAX) || c.at + c.seconds > duration + 0.001 ||
      c.at < end - 0.001 || !text(c.visual, 160) || (c.said !== undefined && (typeof c.said !== "string" || c.said.length > 300)) ||
      (c.clip !== undefined && (typeof c.clip !== "string" || !/^[\w-]{1,64}$/.test(c.clip))) || (c.pip !== undefined && c.pip !== true)) return false;
    ids.add(c.id);
    end = c.at + c.seconds;
  }
  return true;
}

export function validCredit(c: unknown): c is StudioCredit {
  const v = c as StudioCredit;
  return !!v && typeof v === "object" && typeof v.path === "string" && isStockPath(v.path) && stockProviders.includes(v.provider) &&
    text(v.author, 120) && (v.authorUrl === undefined || https(v.authorUrl)) && https(v.page) && text(v.licence, 80) && https(v.licenceUrl) &&
    between(v.downloadedAt, 1e12, 1e14);
}
export function validCredits(input: unknown): input is StudioCredit[] | undefined {
  return input === undefined || (Array.isArray(input) && input.length <= 48 && input.every(validCredit) &&
    new Set(input.map((c: StudioCredit) => c.path)).size === input.length);
}

/** Fields of a credit in a fixed order (what is stored). */
export const cleanCredit = (c: StudioCredit): StudioCredit => ({
  path: c.path, provider: c.provider, author: c.author.trim(), ...(c.authorUrl ? { authorUrl: c.authorUrl } : {}),
  page: c.page, licence: c.licence.trim(), licenceUrl: c.licenceUrl, downloadedAt: c.downloadedAt,
});

/**
 * The cutaways as stored: an entry whose layer is gone (deleted on the timeline) needs footage again. Credits: one per
 * stock file still shown, the server's own record of the download first (`known`), else the one sent (checked).
 */
export function tidyCutaways<T extends { clips?: StudioClip[]; cutaways?: StudioCutaway[]; credits?: StudioCredit[] }>(
  story: T, known: (path: string) => StudioCredit | null = () => null): T {
  const clips = story.clips ?? [];
  const out = { ...story };
  if (story.cutaways) {
    out.cutaways = story.cutaways.map(c => {
      if (!c.clip || clips.some(x => x.id === c.clip)) return { ...c };
      const { clip: _gone, ...rest } = c;
      return rest;
    });
    if (!out.cutaways.length) delete out.cutaways;
  }
  const used = [...new Set(clips.filter(c => c.kind === "visual" && isStockPath(c.path)).map(c => c.path))];
  const credits = used.flatMap(path => {
    const c = known(path) ?? story.credits?.find(x => x.path === path);
    return c && validCredit(c) ? [cleanCredit(c)] : [];
  });
  if (credits.length) out.credits = credits; else delete out.credits;
  return out;
}

/** Stock files shown on the timeline without a complete credit: the export is refused while there is one. */
export function missingCredits(story: { clips?: StudioClip[]; credits?: StudioCredit[] }): string[] {
  const paths = [...new Set((story.clips ?? []).filter(c => c.kind === "visual" && !c.off && isStockPath(c.path)).map(c => c.path))];
  return paths.filter(p => !story.credits?.some(c => c.path === p && validCredit(c)));
}

/**
 * Turns a proposed shot list into stored entries: sorted, the length kept between 1.5 and 5 s (2.5 s by default),
 * inside the film, overlaps removed (a later entry starts after the previous one ends, and is dropped when less than
 * 1.5 s is left). Earlier entries that already have a clip are kept as they are, and new ones may not cover them.
 */
export function shotList(proposed: { at: number; seconds?: number; visual: string; said?: string }[], duration: number,
  kept: StudioCutaway[] = [], newId: (i: number) => string = i => "cw" + (i + 1)): StudioCutaway[] {
  const placed = kept.filter(c => c.clip);
  const all: StudioCutaway[] = [...placed];
  const fresh = proposed.filter(p => between(p.at, 0, duration) && text(p.visual, 160))
    .map(p => ({ at: r2(p.at), seconds: r2(Math.min(CUTAWAY_MAX, Math.max(CUTAWAY_MIN, between(p.seconds, 0, 60) ? p.seconds : CUTAWAY_DEFAULT))),
      visual: p.visual.trim(), ...(typeof p.said === "string" && p.said.trim() ? { said: p.said.trim().slice(0, 300) } : {}) }))
    .sort((a, b) => a.at - b.at);
  let n = 0;
  for (const p of fresh) {
    const sorted = [...all].sort((a, b) => a.at - b.at);
    let start = p.at;
    for (const c of sorted) if (c.at <= start + 1e-6 && c.at + c.seconds > start) start = c.at + c.seconds;
    const next = sorted.find(c => c.at > start + 1e-6);
    const end = Math.min(start + p.seconds, next ? next.at : Infinity, duration);
    if (end - start < CUTAWAY_MIN - 1e-6) continue;
    while (all.some(c => c.id === newId(n)) || kept.some(c => c.id === newId(n))) n++;
    all.push({ id: newId(n++), at: r2(start), seconds: r2(end - start), visual: p.visual, ...(p.said ? { said: p.said } : {}) });
    if (all.length >= MAX_CUTAWAYS) break;
  }
  return all.sort((a, b) => a.at - b.at);
}

/** The words spoken during [from, to) of the film, or "" (a cutaway must sit on something actually said). */
export function saidBetween(words: { start: number; end: number; text: string }[] | undefined, from: number, to: number): string {
  return (words ?? []).filter(w => w.end > from && w.start < to).map(w => w.text).join(" ").trim();
}

export interface PickedFile { path: string; name: string; seconds?: number; still?: boolean }

/**
 * Places the chosen file on cutaway `id`: a silent visual layer from its time, trimmed to fit the entry, the film and
 * the file. Swapping replaces the previous layer at the same place in the stack. Returns null when it cannot fit.
 */
export function placeCutaway<T extends { clips?: StudioClip[]; cutaways?: StudioCutaway[]; credits?: StudioCredit[] }>(
  story: T, id: string, file: PickedFile, duration: number, credit?: StudioCredit): T | null {
  const entry = story.cutaways?.find(c => c.id === id);
  if (!entry) return null;
  const length = r2(Math.min(entry.seconds, duration - entry.at, file.still ? Infinity : file.seconds ?? entry.seconds));
  if (!(length >= 0.2)) return null;
  const clipId = "cut-" + entry.id;
  const clip: StudioClip = {
    id: clipId, kind: "visual", name: file.name.slice(0, 100) || "Plan de coupe", path: file.path, start: entry.at, inPoint: 0, outPoint: length,
    ...(entry.pip ? { x: 0.72, y: 0.28, scale: 0.42, opacity: 1, fit: "cover" as const } : { x: 0.5, y: 0.5, scale: 1, opacity: 1, fit: "cover" as const }),
  };
  const clips = story.clips ?? [];
  const at = clips.findIndex(c => c.id === (entry.clip ?? clipId));
  const nextClips = at >= 0 ? clips.map((c, i) => i === at ? clip : c) : [...clips, clip];
  const credits = credit ? [...(story.credits ?? []).filter(c => c.path !== credit.path), cleanCredit(credit)] : story.credits;
  return tidyCutaways({ ...story, clips: nextClips, cutaways: story.cutaways!.map(c => c.id === id ? { ...c, clip: clipId } : c), ...(credits ? { credits } : {}) });
}

/** Takes the footage off cutaway `id` (the entry stays, needing footage again), or drops the entry with `forget`. */
export function removeCutaway<T extends { clips?: StudioClip[]; cutaways?: StudioCutaway[]; credits?: StudioCredit[] }>(story: T, id: string, forget = false): T {
  const entry = story.cutaways?.find(c => c.id === id);
  if (!entry) return story;
  const clips = (story.clips ?? []).filter(c => c.id !== entry.clip);
  const cutaways = story.cutaways!.flatMap(c => c.id !== id ? [c] : forget ? [] : [(({ clip: _c, ...rest }) => rest)(c)]);
  const out = { ...story, cutaways, clips } as T;
  if (!clips.length) delete out.clips;
  return tidyCutaways(out);
}

/** Switches cutaway `id` between full frame and a picture in a corner (its layer follows). */
export function togglePip<T extends { clips?: StudioClip[]; cutaways?: StudioCutaway[] }>(story: T, id: string): T {
  const entry = story.cutaways?.find(c => c.id === id);
  if (!entry) return story;
  const pip = !entry.pip;
  const cutaways = story.cutaways!.map(c => c.id !== id ? c : pip ? { ...c, pip: true as const } : (({ pip: _p, ...rest }) => rest)(c));
  const clips = (story.clips ?? []).map(c => c.id !== entry.clip ? c : { ...c, ...(pip ? { x: 0.72, y: 0.28, scale: 0.42 } : { x: 0.5, y: 0.5, scale: 1 }) });
  return { ...story, cutaways, ...(story.clips ? { clips } : {}) };
}

/** The credits text to paste in the video's description, one line per clip, in French or English. */
export function creditsText(credits: StudioCredit[] | undefined, locale = "fr"): string {
  if (!credits?.length) return "";
  const en = locale.startsWith("en");
  const site = { pexels: "Pexels", pixabay: "Pixabay" } as const;
  const head = en ? "Stock footage:" : "Images d’illustration :";
  return [head, ...credits.map(c => `- ${c.author} ${en ? "on" : "sur"} ${site[c.provider]} (${c.page}) — ${c.licence}`)].join("\n");
}

/** Clips that end past `duration` or overlap another cutaway layer (for the checks of the tests and the bot). */
export function cutawayProblems(story: { clips?: StudioClip[]; cutaways?: StudioCutaway[] }, duration: number): string[] {
  const layers = (story.cutaways ?? []).flatMap(c => story.clips?.filter(x => x.id === c.clip) ?? []).sort((a, b) => a.start - b.start);
  const out: string[] = [];
  layers.forEach((c, i) => {
    if (c.start + clipLength(c) > duration + 0.001) out.push(c.id + " ends after the film");
    const next = layers[i + 1];
    if (next && c.start + clipLength(c) > next.start + 0.001) out.push(c.id + " overlaps " + next.id);
  });
  return out;
}
