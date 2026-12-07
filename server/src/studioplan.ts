/**
 * F18 and F11 of the studio (docs/STUDIO-VIDEO.md): a brief or a document becomes a plan, then a first draft on the
 * ordinary timeline, with storyboard cards the owner reviews.
 *
 * The bot writes the plan (it reads the brief or the document with its usual tools); this module checks and completes
 * it: narration lines that do not fit their shot at a normal speaking rate (2.5 words per second) are split, the
 * lengths reach the target (± 10 %), numbers that are not in the source text are flagged, and the cost is estimated
 * (free local steps say « free », paid generations show their price). The draft is then built with free steps only:
 * the user's media, drawn animated templates (studiomotionpresets.ts), word captions, transitions, music ducking and
 * the presenter layout; a shot that needs footage or a paid picture stays a placeholder and goes into the missing list.
 *
 * The plan is stored in the project (`plan`), so it follows every version. Only the owner approves it (route
 * POST /bots/:id/video-studio/plan): the bot's own tools and the editor's saves keep the approval as it was stored.
 */
import type { StudioStory } from "./videostudio.js";
import type { StudioClip } from "./studioclips.js";
import type { StudioLayer } from "./studiolayers.js";
import type { StudioWord } from "./studiowords.js";
import { buildPreset, presetById } from "./studiomotionpresets.js";
import { safeAreaOf, validPlatform, platformSpecs, type StudioPlatform } from "./studioplatforms.js";

export const planSources = ["user", "graphic", "ai"] as const;
export type PlanSource = (typeof planSources)[number];
export const planPresenters = ["own", "voice", "none"] as const;
export type PlanPresenter = (typeof planPresenters)[number];
export const planReviewStates = ["accepted", "revise", "new"] as const;
export type PlanReviewState = (typeof planReviewStates)[number];

/** One earlier version of a storyboard card (F11): kept, numbered, never reused. */
export interface PlanOption { n: number; narration: string; visual: string; source: PlanSource; media?: string; preset?: string }
export interface PlanShot {
  narration: string;
  /** What is seen during the line, in plain words. */
  visual: string;
  source: PlanSource;
  seconds: number;
  /** The user's picture or video (source « user »). */
  media?: string;
  /** An animated template (source « graphic ») and its inputs. */
  preset?: string;
  values?: Record<string, string | number | string[]>;
  /** The passage of the document this line comes from. */
  quote?: string;
  /** Numbers on screen or in the narration that are not in the document (to check). */
  check?: string[];
  /** Price of the paid generation in US dollars (absent: free); `ceiling`: the most it can cost (exact price not known). */
  usd?: number;
  ceiling?: true;
  /** Number of the option on show, and the earlier options (F11). */
  option: number;
  options?: PlanOption[];
  review?: { state: PlanReviewState; note?: string };
}
export interface StudioPlan {
  status: "pending" | "approved";
  approvedAt?: number;
  hook: string;
  target: number;
  presenter: PlanPresenter;
  music: boolean;
  cta?: string;
  tone?: string;
  /** Choices made for the user when the brief did not say (shown with the plan). */
  assumptions?: string[];
  /** What was left out of a long document. */
  left?: string;
  shots: PlanShot[];
}

export const WORDS_PER_SECOND = 2.5;
export const MAX_PLAN_SHOTS = 40;
const MAX_SHOT_SECONDS = 8;
const MIN_SHOT_SECONDS = 1.5;
const round = (n: number) => Math.round(n * 100) / 100;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const between = (n: unknown, low: number, high: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;
const uploads = /^uploads\/[^/\\]{1,180}\.(?:png|jpe?g|webp|gif|mp4|webm|mov)$/i;
const isVideo = (path: string) => /\.(?:mp4|webm|mov)$/i.test(path);

/** Seconds a line needs at a normal speaking rate, with a short breath. */
export const secondsFor = (line: string) => words(line).length / WORDS_PER_SECOND + 0.4;

/** Splits a line that does not fit one shot: at sentence ends first, then commas, then in halves. */
export function splitLine(line: string, maxWords = Math.floor(MAX_SHOT_SECONDS * WORDS_PER_SECOND - 1)): string[] {
  const all = words(line);
  if (all.length <= maxWords) return [line.trim()];
  for (const mark of [/(?<=[.!?…])\s+/, /(?<=[,;:])\s+/]) {
    const parts = line.split(mark).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      // Join the pieces back as long as they fit, then split what is still too long.
      const out: string[] = [];
      for (const p of parts) {
        const last = out.at(-1);
        if (last && words(last).length + words(p).length <= maxWords) out[out.length - 1] = last + " " + p;
        else out.push(p);
      }
      if (out.length > 1) return out.flatMap(p => splitLine(p, maxWords));
    }
  }
  const half = Math.ceil(all.length / 2);
  return [...splitLine(all.slice(0, half).join(" "), maxWords), ...splitLine(all.slice(half).join(" "), maxWords)];
}

/** Numbers (with their decimal part) written in a text, for the check against the document. */
const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => n.replace(",", "."));

export interface PlanInput {
  hook: string; target: number; presenter: PlanPresenter; music: boolean; cta?: string; tone?: string;
  assumptions?: string[]; left?: string;
  shots: { narration: string; visual: string; source: PlanSource; media?: string; preset?: string; values?: Record<string, unknown>; quote?: string; seconds?: number }[];
}
export interface PlanPrices { picture: { usd: number; known: boolean } }

/**
 * Checks the bot's plan and completes it (split lines, lengths, number checks, prices). Returns a message for the bot
 * when it cannot be used: too long for the target, unknown template, a media that is not an upload…
 */
export function makePlan(input: PlanInput, prices: PlanPrices, sourceText = ""): StudioPlan | { error: string } {
  if (!input || !text(input.hook, 200) || !between(input.target, 15, 300) || !planPresenters.includes(input.presenter) ||
    typeof input.music !== "boolean" || !Array.isArray(input.shots) || !input.shots.length)
    return { error: "The plan needs a hook (200 characters at most), a target length from 15 to 300 seconds, a presenter (own, voice or none), music true or false, and shots." };
  const shots: PlanShot[] = [];
  for (const [i, s] of input.shots.entries()) {
    const where = `Shot ${i + 1}`;
    if (!s || !text(s.narration, 1200) || !text(s.visual, 200) || !s.visual.trim() || !planSources.includes(s.source))
      return { error: `${where}: narration (1200 characters at most), visual (200 at most) and source (user, graphic or ai) are needed.` };
    if (s.media !== undefined && (!uploads.test(s.media) || s.source !== "user"))
      return { error: `${where}: media must be an uploads/ picture or video of the user, with source "user".` };
    if (s.preset !== undefined && (s.source !== "graphic" || !presetById(s.preset)))
      return { error: `${where}: unknown template "${s.preset}" (see video_studio_catalog), or source is not "graphic".` };
    if (s.quote !== undefined && !text(s.quote, 400)) return { error: `${where}: quote is 400 characters at most.` };
    const lines = s.narration.trim() ? splitLine(s.narration) : [""];
    for (const [j, line] of lines.entries()) {
      const base: PlanShot = { narration: line, visual: s.visual.trim(), source: s.source, option: 1,
        seconds: Math.min(MAX_SHOT_SECONDS * 1.25, Math.max(MIN_SHOT_SECONDS, line ? secondsFor(line) : s.seconds ?? 2.5, s.seconds ?? 0)),
        ...(s.media ? { media: s.media } : {}), ...(s.preset ? { preset: s.preset } : {}),
        ...(s.values && j === 0 ? { values: s.values as PlanShot["values"] } : {}), ...(s.quote ? { quote: s.quote } : {}) };
      shots.push(base);
    }
  }
  if (shots.length > MAX_PLAN_SHOTS) return { error: `The plan has ${shots.length} shots once long lines are split; ${MAX_PLAN_SHOTS} at most. Shorten the narration.` };
  // Lengths: never shorter than the narration needs; a short plan is stretched to the target, a long one refused.
  const needed = shots.reduce((n, s) => n + s.seconds, 0);
  if (needed > input.target * 1.1)
    return { error: `The narration needs about ${Math.round(needed)} s at ${WORDS_PER_SECOND} words per second, but the target is ${input.target} s (± 10 %). Shorten it (summarise, and tell the user what you left out in "left").` };
  const stretch = needed < input.target ? input.target / needed : 1;
  for (const s of shots) s.seconds = round(s.seconds * stretch);
  // Numbers not found in the document are flagged for the user to check.
  const known = new Set(numbersIn(sourceText));
  for (const s of shots) {
    const said = [...numbersIn(s.narration), ...Object.values(s.values ?? {}).flatMap(v => numbersIn(Array.isArray(v) ? v.join(" ") : String(v)))];
    const check = [...new Set(said.filter(n => !known.has(n)))];
    if (sourceText && check.length) s.check = check.slice(0, 8);
  }
  // Prices: only a generated picture costs money here; everything else is drawn or supplied for free.
  for (const s of shots) if (s.source === "ai") { s.usd = round(prices.picture.usd); if (!prices.picture.known) s.ceiling = true; }
  return {
    status: "pending", hook: input.hook.trim(), target: input.target, presenter: input.presenter, music: input.music,
    ...(input.cta?.trim() ? { cta: input.cta.trim().slice(0, 120) } : {}), ...(input.tone?.trim() ? { tone: input.tone.trim().slice(0, 60) } : {}),
    ...(input.assumptions?.length ? { assumptions: input.assumptions.filter(a => typeof a === "string" && a.trim()).slice(0, 6).map(a => a.slice(0, 160)) } : {}),
    ...(input.left?.trim() ? { left: input.left.trim().slice(0, 400) } : {}),
    shots,
  };
}

/** Free and paid parts of a plan: what is free, what costs (known prices), and how many prices are unknown. */
export function planCost(plan: StudioPlan) {
  const paid = plan.shots.filter(s => s.source === "ai");
  const usd = round(paid.reduce((n, s) => n + (s.usd ?? 0), 0));
  return { free: paid.length === 0 && plan.presenter !== "voice", paidShots: paid.length, usd, ceiling: paid.some(s => s.ceiling), voice: plan.presenter === "voice" };
}

/** Shots that wait for something the user must supply or approve (F11 missing list). */
export type MissingWhy = "upload" | "paid";
export function missingShots(plan: StudioPlan, scenes?: { media: string }[]): { n: number; visual: string; why: MissingWhy }[] {
  return plan.shots.flatMap((s, i) => {
    // A shot whose scene got a picture since (the bot or the owner put one) is no longer missing.
    if (s.source !== "graphic" && scenes?.[i]?.media && scenes[i].media !== scenes[0]?.media) return [];
    const why: MissingWhy | null = s.source === "user" && !s.media ? "upload" : s.source === "ai" && !s.media ? "paid" : null;
    return why ? [{ n: i + 1, visual: s.visual, why }] : [];
  });
}

/**
 * Plans saved while a « stock » source existed: such a shot (and an earlier option of a card) becomes a « user » shot
 * without media, a placeholder waiting for the owner's own picture, so an old project still opens. Anything else is
 * returned as it is.
 */
export function legacyPlan(p: unknown): unknown {
  const plan = p as { shots?: unknown } | null;
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.shots)) return p;
  const fix = <T,>(x: T): T => {
    if (!x || typeof x !== "object" || (x as { source?: unknown }).source !== "stock") return x;
    const { media: _media, ...rest } = x as T & { media?: unknown };
    return { ...rest, source: "user" } as T;
  };
  if (!JSON.stringify(plan.shots).includes('"stock"')) return p;
  return { ...plan, shots: plan.shots.map(s => {
    const shot = fix(s) as { options?: unknown };
    return shot && typeof shot === "object" && Array.isArray(shot.options) ? { ...shot, options: shot.options.map(fix) } : shot;
  }) };
}

export function validPlan(p: unknown, scenes: number): p is StudioPlan | undefined {
  if (p === undefined) return true;
  const plan = p as StudioPlan;
  return !!plan && typeof plan === "object" && (plan.status === "pending" || plan.status === "approved") &&
    (plan.approvedAt === undefined || between(plan.approvedAt, 0, 1e15)) && text(plan.hook, 200) && between(plan.target, 15, 300) &&
    planPresenters.includes(plan.presenter) && typeof plan.music === "boolean" && (plan.cta === undefined || text(plan.cta, 120)) &&
    (plan.tone === undefined || text(plan.tone, 60)) && (plan.left === undefined || text(plan.left, 400)) &&
    (plan.assumptions === undefined || (Array.isArray(plan.assumptions) && plan.assumptions.length <= 6 && plan.assumptions.every(a => text(a, 160)))) &&
    Array.isArray(plan.shots) && plan.shots.length >= 1 && plan.shots.length <= Math.max(MAX_PLAN_SHOTS, scenes) &&
    plan.shots.every(validShot);
}
const validOption = (o: PlanOption) => !!o && typeof o === "object" && Number.isInteger(o.n) && o.n >= 1 && text(o.narration, 1200) &&
  text(o.visual, 200) && planSources.includes(o.source) && (o.media === undefined || uploads.test(o.media)) && (o.preset === undefined || !!presetById(o.preset));
function validShot(s: PlanShot): boolean {
  return !!s && typeof s === "object" && text(s.narration, 1200) && text(s.visual, 200) && planSources.includes(s.source) &&
    between(s.seconds, 0.5, 60) && (s.media === undefined || uploads.test(s.media)) && (s.preset === undefined || !!presetById(s.preset)) &&
    (s.values === undefined || (typeof s.values === "object" && !Array.isArray(s.values) && JSON.stringify(s.values).length <= 4000)) &&
    (s.quote === undefined || text(s.quote, 400)) && (s.check === undefined || (Array.isArray(s.check) && s.check.length <= 8 && s.check.every(c => text(c, 20)))) &&
    (s.usd === undefined || between(s.usd, 0, 1000)) && (s.ceiling === undefined || s.ceiling === true) && Number.isInteger(s.option) && s.option >= 1 &&
    (s.options === undefined || (Array.isArray(s.options) && s.options.length <= 20 && s.options.every(validOption) && s.options.every(o => o.n !== s.option))) &&
    (s.review === undefined || (!!s.review && planReviewStates.includes(s.review.state) && (s.review.note === undefined || text(s.review.note, 500)) &&
      (s.review.state !== "revise" || !!s.review.note?.trim())));
}

/** Word captions for a line spread over its shot at the speaking rate (a synthetic voice reads at about this pace). */
function lineWords(line: string, start: number, seconds: number): StudioWord[] {
  const list = words(line).map(w => w.slice(0, 40));
  if (!list.length) return [];
  const step = Math.min(1 / WORDS_PER_SECOND, (seconds - 0.3) / list.length);
  return list.map((w, i) => ({ start: round(start + 0.15 + i * step), end: round(start + 0.15 + (i + 1) * step - 0.02), text: w }));
}

const transitionsCycle = ["fade", "slide-up", "zoom", "wipe-circle", "slide"] as const;

/**
 * The first draft on the timeline: one scene per shot. Free steps only: the user's media, templates, word captions,
 * transitions, ducking, and the presenter layout (full screen for the hook, then a small round picture in a corner).
 */
export function storyFromPlan(plan: StudioPlan, o: { title: string; aspect: StudioStory["aspect"]; platform?: StudioPlatform; music?: string; presenterMedia?: string }): StudioStory {
  const platform = o.platform && validPlatform(o.platform) && platformSpecs[o.platform].aspect === o.aspect ? o.platform : undefined;
  const safe = safeAreaOf(platform);
  const scenes: StudioStory["scenes"] = [];
  const layers: StudioLayer[] = [];
  const all: StudioWord[] = [];
  let at = 0;
  for (const [i, s] of plan.shots.entries()) {
    const media = i === 0 && o.presenterMedia ? o.presenterMedia : s.source === "user" && s.media ? s.media : "";
    const placeholder = !media && s.source !== "graphic";
    scenes.push({
      // A placeholder says what to supply; a picture moves gently; a template is drawn over a plain backdrop.
      text: placeholder ? "➕ " + s.visual.slice(0, 110) : i === 0 && !media ? plan.hook.slice(0, 120) : "",
      seconds: s.seconds, style: media ? "capture" : "editorial", media,
      ...(i > 0 ? { transition: transitionsCycle[(i - 1) % transitionsCycle.length] } : {}),
      ...(media && !isVideo(media) ? { camera: "ken-burns" as const } : {}),
    } as StudioStory["scenes"][number]);
    if (s.source === "graphic" && s.preset) {
      const built = buildPreset({ id: s.preset, start: round(at), length: Math.max(s.seconds, 0.5), values: s.values }, "plan-" + (i + 1), safe);
      if (!("error" in built)) layers.push(...built.layers);
    }
    if (plan.presenter !== "own") all.push(...lineWords(s.narration, at, s.seconds));
    at = round(at + s.seconds);
  }
  const clips: StudioClip[] = [];
  if (plan.presenter === "own" && o.presenterMedia && isVideo(o.presenterMedia) && plan.shots.length > 1) {
    // The presenter's own video: full screen on the hook, then round in the bottom corner over the visuals; its sound
    // runs from the start under every shot.
    const hook = plan.shots[0].seconds;
    clips.push({ id: "presenter", kind: "visual", name: "Présentateur", path: o.presenterMedia, start: hook, inPoint: hook, outPoint: at,
      x: 0.92, y: 0.78, scale: 0.42, fit: "cover", shape: "circle" });
    clips.push({ id: "presenter-voice", kind: "audio", name: "Voix du présentateur", path: o.presenterMedia, start: 0, inPoint: 0, outPoint: at, volume: 1 });
  }
  return {
    title: o.title, aspect: o.aspect, audio: plan.music && o.music ? o.music : "", offset: 0, muted: false, scenes,
    ...(platform ? { platform } : {}),
    ...(clips.length ? { clips } : {}),
    ...(layers.length ? { layers } : {}),
    ...(all.length ? { words: all, wordStyle: { look: "highlight" as const, perLine: 3, place: "bottom" as const, ink: "#ffffff", accent: "#ffd23f" } } : {}),
    ...(plan.music && o.music ? { ducking: { db: 12, tracks: ["music"] } } : {}),
    plan,
  };
}

export interface ShotChange { narration?: string; visual?: string; source?: PlanSource; media?: string; preset?: string; values?: Record<string, unknown> }

/**
 * Changes one storyboard card and only its part of the timeline (its scene, its template, its word captions): the
 * option on show goes into the card's history with its number (F11), the new one takes the next number. `restore`
 * brings back an earlier option instead. The shot keeps its length; a line too long for it is refused.
 */
export function reviseShot(story: StudioStory, index: number, change: ShotChange | { restore: number }): StudioStory | { error: string } {
  const plan = story.plan;
  if (!plan || !Number.isInteger(index) || index < 0 || index >= plan.shots.length || index >= story.scenes.length)
    return { error: `There is no shot ${index + 1} in this plan.` };
  const shot = plan.shots[index];
  const current: PlanOption = { n: shot.option, narration: shot.narration, visual: shot.visual, source: shot.source,
    ...(shot.media ? { media: shot.media } : {}), ...(shot.preset ? { preset: shot.preset } : {}) };
  const options = shot.options ?? [];
  let next: PlanShot;
  const numbers = [shot.option, ...options.map(o => o.n)];
  if ("restore" in change) {
    const old = options.find(o => o.n === change.restore);
    if (!old) return { error: `Shot ${index + 1} has no option ${change.restore}.` };
    next = { ...shot, narration: old.narration, visual: old.visual, source: old.source, option: old.n, options: [...options.filter(o => o !== old), current] };
    delete next.media; delete next.preset; delete next.values;
    if (old.media) next.media = old.media;
    if (old.preset) next.preset = old.preset;
    if (next.source !== "ai") { delete next.usd; delete next.ceiling; }
  } else {
    const source = change.source ?? shot.source;
    if (!planSources.includes(source)) return { error: "source is user, graphic or ai." };
    if (change.narration !== undefined && !text(change.narration, 1200)) return { error: "narration is 1200 characters at most." };
    if (change.visual !== undefined && (!text(change.visual, 200) || !change.visual.trim())) return { error: "visual is 1 to 200 characters." };
    if (change.media !== undefined && (!uploads.test(change.media) || source !== "user")) return { error: "media must be an uploads/ picture or video, with source \"user\"." };
    if (change.preset !== undefined && (source !== "graphic" || !presetById(change.preset))) return { error: `Unknown template "${change.preset}", or source is not "graphic".` };
    next = { ...shot, narration: (change.narration ?? shot.narration).trim(), visual: (change.visual ?? shot.visual).trim(), source,
      option: Math.max(...numbers) + 1, options: [...options, current].slice(-20) };
    if (source !== "user") delete next.media; else if (change.media) next.media = change.media;
    if (source !== "graphic") { delete next.preset; delete next.values; } else {
      if (change.preset) next.preset = change.preset;
      if (change.values) next.values = change.values as PlanShot["values"];
    }
    if (source === "ai") { next.usd = shot.usd ?? 0; if (shot.ceiling) next.ceiling = true; } else { delete next.usd; delete next.ceiling; }
  }
  delete next.review;
  if (next.narration && secondsFor(next.narration) > shot.seconds + 0.05)
    return { error: `Shot ${index + 1} lasts ${shot.seconds} s: its line can have about ${Math.floor((shot.seconds - 0.4) * WORDS_PER_SECOND)} words. Shorten it, or lengthen the shot first (video_studio_edit trim).` };
  if (next.source === "graphic" && !next.preset) return { error: `Shot ${index + 1}: choose a template (preset) for a drawn shot.` };
  // Only this shot's part of the timeline is rebuilt.
  const start = round(story.scenes.slice(0, index).reduce((n, c) => n + c.seconds, 0)), end = round(start + story.scenes[index].seconds);
  const built = storyFromPlan({ ...plan, shots: [next] }, { title: story.title, aspect: story.aspect });
  const scene = { ...story.scenes[index], ...built.scenes[0], seconds: story.scenes[index].seconds };
  if (index === 0) delete (scene as { transition?: string }).transition; else if (story.scenes[index].transition) scene.transition = story.scenes[index].transition;
  if (!(scene as { camera?: string }).camera) delete (scene as { camera?: string }).camera;
  if (index > 0 && next.source === "graphic") scene.text = "";
  if (index === 0 && plan.presenter === "own" && !built.scenes[0].media && story.scenes[0].media) Object.assign(scene, { media: story.scenes[0].media, style: "capture", text: "" });
  const gid = "plan-" + (index + 1);
  const layers = (story.layers ?? []).filter(l => l.id !== gid && l.parent !== gid && !l.parent?.startsWith(gid + "-"));
  if (next.source === "graphic" && next.preset) {
    const tpl = buildPreset({ id: next.preset, start, length: story.scenes[index].seconds, values: next.values }, gid, safeAreaOf(story.platform));
    if ("error" in tpl) return tpl;
    layers.push(...tpl.layers);
  }
  const kept = (story.words ?? []).filter(w => w.end <= start + 1e-6 || w.start >= end - 1e-6);
  const fresh = plan.presenter === "own" ? [] : lineWords(next.narration, start, end - start);
  const all = [...kept, ...fresh].sort((a, b) => a.start - b.start);
  const out: StudioStory = { ...story, scenes: story.scenes.map((c, i) => i === index ? scene : c),
    plan: { ...plan, shots: plan.shots.map((x, i) => i === index ? next : x) } };
  if (layers.length) out.layers = layers; else delete out.layers;
  if (all.length) { out.words = all; out.wordStyle = story.wordStyle ?? { look: "highlight", perLine: 3, place: "bottom", ink: "#ffffff", accent: "#ffd23f" }; }
  else delete out.words;
  return out;
}
