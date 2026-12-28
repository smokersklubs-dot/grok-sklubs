import { offerVideoHandoff } from "./video-handoff.js";
import { join } from "node:path";
import { registerStudioCaptionTranslation } from "./studiocaptiontranslateroutes.js";
import { studioCollection } from "./studiocollection.js";
import { ownerId } from "./googlelogin.js";
import { composeSchema, scoreStory, videoScore } from "./studioscore.js";
import { editSheet } from "./studioeditsheet.js";
import { randomUUID,createHash } from "node:crypto";
import type { BuiltinTool } from "./agent/tools.js";
import type { Hono } from "hono";
import { attachmentAt,readLibraryFile } from "./computer.js";
import { SOCIAL_LOCAL_MEDIA_MAX } from "./social-local-policy.js";
import { config } from "./config.js";
import { publishPage } from "./agent/pagetools.js";
import { videoWorkflows } from "./videoworkflows.js";
import { pageFiles, pageVersions } from "./pagefiles.js";
import { bots, pages } from "./store.js";
import { cleanMarkers, clipBlends, clipShapes, clipLength, markersCsv, MAX_CLIPS, MAX_PROJECT_SECONDS, MAX_SHOTS, validClips, validMarkers, type StudioClip, type StudioMarker } from "./studioclips.js";
import { isStudioTechnique, studioTechniques, type StudioTechnique } from "./studiotechniques.js";
import { validCaptions, type StudioCaption } from "./studiocaptions.js";
import { studioCaptionStyles, studioMixSchema, validStudioMix, validCaptionStyle, type StudioMix, type StudioCaptionStyle } from "./studioproductionsettings.js";
import { enqueueRoughCut, enqueueRushProject } from "./studiorushtasks.js";
import { rushToolRun } from "./studiorushtool.js";
import { studioDesktopReady } from "./studioexec.js";
import { roughStrengths } from "./studioretakes.js";
import { roughSource, validRoughReview, type RoughReview } from "./studioroughcut.js";
import { studioMotionSchema, validStudioMotion, type StudioMotion } from "./studiomotion.js";
import { validTrack } from "./studioreframe.js";
import { shotPresets, validBeats, validLook, validShotPresets, type StudioLook, type StudioShotPresets } from "./studiopresets.js";
import { montageArgs, montageProperties, montageSceneProperties } from "./studiomontage.js";
import { platformSpecs, validPlatform, validStudioAspect, studioAspects, type StudioPlatform } from "./studioplatforms.js";
import { cleanWords, cleanWordStyle, validWords, validWordStyle, type StudioWord, type StudioWordStyle } from "./studiowords.js";
import { validDucking, type StudioDucking } from "./studioducking.js";
import { cleanLayers, validBrand, validLayers, type StudioBrand, type StudioLayer } from "./studiolayers.js";
import { cleanEffects, validEffects, type StudioEffect } from "./studioeffects.js";
import { legacyPlan, validPlan, type StudioPlan } from "./studioplan.js";
import { tidyCutaways, validCutaways, type StudioCutaway } from "./studiocutaways.js";
import { cleanPace, validPace, type StudioPace } from "./studiopacing.js";
import { refusalText } from "./apierrors.js";

interface Scene extends StudioShotPresets {
  technique?: StudioTechnique;
  speech?: { speaker: string; text: string; voice: string; path: string };
  text: string;
  seconds: number;
  media: string;
  style: string;
}
export interface StudioStory {
  clips?: StudioClip[];
  captions?: StudioCaption[];
  captionStyle?: StudioCaptionStyle;
  mix?: StudioMix;
  roughCut?: RoughReview;
  motion?: StudioMotion;
  look?: StudioLook;
  beats?: number[];
  markers?: StudioMarker[];
  /** Export preset of a platform: size, bitrate, loudness and covered zones (studioplatforms.ts). */
  platform?: StudioPlatform;
  /** Word timings of the speech, in seconds of the film (studiowords.ts). */
  words?: StudioWord[];
  /** Word-by-word animated captions drawn from `words`, instead of the classic subtitles. */
  wordStyle?: StudioWordStyle;
  /** Music ducking under speech (studioducking.ts). */
  ducking?: StudioDucking;
  /** Motion layers: text, shapes, backgrounds, adjustment layers and preset groups (studiolayers.ts). */
  layers?: StudioLayer[];
  /** The project's three brand colours (@1, @2, @3 in layers and presets). */
  brand?: StudioBrand;
  /** Looks on the whole film (studioeffects.ts). */
  effects?: StudioEffect[];
  /** The plan this draft was built from, with its storyboard review (studioplan.ts); approved by the owner only. */
  plan?: StudioPlan;
  /** Cutaways over speech (F9): where the owner's own pictures go (studiocutaways.ts). */
  cutaways?: StudioCutaway[];
  /** The pacing of a reference video, numbers only (F12, studiopacing.ts): a guide for planning and editing. */
  pace?: StudioPace;
  title: string;
  aspect: string;
  scenes: Scene[];
  audio: string;
  offset: number;
  muted: boolean;
  /** L30: the owner ticked « Généré par IA » — a visible mention on every frame (in this language), and the IPTC marker in the MP4 (aivideo.ts). */
  aiLabel?: "fr" | "en";
}
const styles = new Set(["editorial", "type", "diagram", "draw", "capture"]);
const visual = /\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i;
const sound = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The tool's yes/no for the « Généré par IA » mention, in the owner's language. */
const aiLabelFor = (v: unknown, locale: string | undefined) => (v === true ? (String(locale ?? "").startsWith("en") ? "en" : "fr") : undefined);

export function storyFor(botId: string, input: any): StudioStory | null {
  if (!input || !Array.isArray(input.scenes) || !input.scenes.length || input.scenes.length > MAX_SHOTS ||
      !validClips(input.clips) || input.clips?.some((clip: StudioClip) => !attachmentAt(botId, clip.path) ||
        (clip.cleanOf !== undefined && !attachmentAt(botId, clip.cleanOf)))) return null;
  const title = clean(input.title, 110);
  const asset = (value: unknown, ext: RegExp, location: RegExp) =>
    typeof value === "string" &&
    value.length < 200 &&
    location.test(value) &&
    ext.test(value) &&
    !!attachmentAt(botId, value);
  const scenes: Scene[] = [];
  for (const s of input.scenes) {
    if (
      !s ||
      typeof s.text !== "string" ||
      s.text.length > 300 ||
      !Number.isFinite(s.seconds) ||
      s.seconds < 0.5 ||
      s.seconds > 60 ||
      !styles.has(s.style) ||
      (s.technique !== undefined && !isStudioTechnique(s.technique)) ||
      !validShotPresets(s) ||
      (s.media !== "" && !asset(s.media, visual, /^uploads\/[^/\\]+$/))
    )
      return null;
    // Subject following (F4): only on a video shot; its path is recomputed from what was seen and the user's frames, and
    // a track made for another rush (the media was replaced) is dropped.
    const track = s.track === undefined ? undefined : validTrack(s.track, s.media, s.focus);
    if (track === null || (track && !/\.(?:mp4|webm|mov)$/i.test(s.media))) return null;
    const take = s.speech;
    if (take !== undefined && (!take || typeof take.speaker !== "string" || !take.speaker.trim() || take.speaker.length > 64 ||
        typeof take.text !== "string" || take.text.length > 300 || typeof take.voice !== "string" || take.voice.length > 120 ||
        !asset(take.path, sound, /^(?:uploads|audio)\/[^/\\]+$/))) return null;
    scenes.push({
      ...(take ? { speech: { speaker: take.speaker.trim(), text: take.text, voice: take.voice, path: take.path } } : {}),
      ...(s.technique ? { technique: s.technique } : {}),
      text: s.text.trim(), seconds: s.seconds, style: s.style, media: s.media,
      ...shotPresets(s),
      ...(track ? { track } : {}),
    });
  }
  const motion: unknown = input.motion;
  const duration = Math.max(scenes.reduce((sum, scene) => sum + scene.seconds, 0),
    ...(input.clips ?? []).map((clip: StudioClip) => clip.start + clipLength(clip)));
  const source = roughSource({ scenes, clips: input.clips, audio: input.audio });
  // A plan saved before the « stock » source was retired reads as one waiting for the owner's own media.
  const plan = legacyPlan(input.plan);
  if (
    !title ||
    !validStudioAspect(input.aspect) ||
    scenes.reduce((v, s) => v + s.seconds, 0) > MAX_PROJECT_SECONDS ||
    (input.audio !== "" && !asset(input.audio, sound, /^(?:uploads|audio)\/[^/\\]+$/)) ||
    !Number.isFinite(input.offset) ||
    input.offset < 0 ||
    input.offset > MAX_PROJECT_SECONDS ||
    !validCaptions(input.captions, duration) ||
    !validCaptionStyle(input.captionStyle) ||
    !validStudioMix(input.mix) ||
    (input.roughCut !== undefined && source && !validRoughReview(input.roughCut, duration)) ||
    !validStudioMotion(motion, duration) ||
    !validLook(input.look) ||
    !validBeats(input.beats) ||
    !validMarkers(input.markers, duration) ||
    !validPlatform(input.platform) || (input.platform && platformSpecs[input.platform as StudioPlatform].aspect !== input.aspect) ||
    !validWords(input.words, duration) ||
    !validWordStyle(input.wordStyle) ||
    !validDucking(input.ducking) ||
    !validLayers(input.layers, duration, validEffects) ||
    !validBrand(input.brand) ||
    !validEffects(input.effects) ||
    !validPlan(plan, Array.isArray(input.scenes) ? input.scenes.length : 0) ||
    !validCutaways(input.cutaways, duration) || !validPace(input.pace) ||
    (input.clips ?? []).some((c: StudioClip) => c.effects !== undefined && (c.kind !== "visual" || !validEffects(c.effects)))
  )
    return null;
  return tidyCutaways<StudioStory>({
    title,
    ...(motion ? { motion: {
      type: motion.type, start: motion.start, end: motion.end,
      ...(motion.design ? { design: motion.design } : {}),
      ...(motion.placement ? { placement: motion.placement } : {}),
      title: motion.title.trim(), steps: motion.steps.map(step => step.trim()),
    } } : {}),
    ...(input.captionStyle ? { captionStyle: input.captionStyle } : {}),
    ...(input.look ? { look: input.look } : {}),
    ...(input.beats?.length ? { beats: [...input.beats] } : {}),
    ...(input.markers?.length ? { markers: cleanMarkers(input.markers) } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
    ...(input.words ? { words: cleanWords(input.words) } : {}),
    ...(input.wordStyle ? { wordStyle: cleanWordStyle(input.wordStyle) } : {}),
    // A deleted clip may stay in the list: it is dropped here rather than refusing the save.
    ...(input.ducking ? { ducking: { db: input.ducking.db, tracks: input.ducking.tracks.filter((id: string) =>
      id === "music" || (input.clips ?? []).some((c: { id: string }) => c.id === id)) } } : {}),
    ...(input.roughCut && source ? { roughCut: input.roughCut } : {}),
    ...(input.mix ? { mix: { gainDb: input.mix.gainDb, fadeIn: input.mix.fadeIn, fadeOut: input.mix.fadeOut } } : {}),
    ...(input.captions ? { captions: input.captions.map(({ start, end, text }: StudioCaption) => ({ start, end, text: text.trim() })) } : {}),
    ...(input.clips?.length ? { clips: input.clips.map((c: StudioClip) => ({
      id: c.id, kind: c.kind, name: c.name.trim(), path: c.path, start: c.start, inPoint: c.inPoint, outPoint: c.outPoint,
      ...(c.kind === "audio" ? {volume: c.volume ?? 1,
        ...(c.levels ? { levels: c.levels.map(({ t, gain }) => ({ t, gain })) } : {})} : {x: c.x ?? .5, y: c.y ?? .5, scale: c.scale ?? .5, opacity: c.opacity ?? 1, ...(c.fit ? { fit: c.fit } : {}), ...(c.shape ? { shape: c.shape } : {}),
        ...(c.blend ? { blend: c.blend } : {}), ...(c.rotation !== undefined ? { rotation: c.rotation } : {}),
        ...(c.flipX ? { flipX: true as const } : {}), ...(c.flipY ? { flipY: true as const } : {}),
        ...(c.crop ? { crop: { ...c.crop } } : {}), ...(c.chroma ? { chroma: { ...c.chroma } } : {}),
        ...(c.keys ? { keys: c.keys.map(({ t, x, y, scale, opacity, rotation }) => ({ t, ...(rotation !== undefined ? { rotation } : {}), ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}),
          ...(scale !== undefined ? { scale } : {}), ...(opacity !== undefined ? { opacity } : {}) })) } : {})}),
      ...(c.off ? { off: true as const } : {}),
      ...(c.speed !== undefined ? { speed: c.speed } : {}),
      ...(c.pitch ? { pitch: true as const } : {}),
      ...(c.zoom ? { zoom: c.zoom.map(({ t, scale, x, y, ease }) => ({ t, scale, x, y, ...(ease ? { ease } : {}) })) } : {}),
      ...(c.clean ? { clean: c.clean, cleanOf: c.cleanOf } : {}),
      ...(c.effects ? { effects: cleanEffects(c.effects) } : {}),
    })) } : {}),
    ...(input.layers ? { layers: cleanLayers(input.layers, cleanEffects) } : {}),
    ...(input.brand ? { brand: { colors: [input.brand.colors[0], input.brand.colors[1], input.brand.colors[2]] as [string, string, string] } } : {}),
    ...(input.effects ? { effects: cleanEffects(input.effects) } : {}),
    ...(plan ? { plan: JSON.parse(JSON.stringify(plan)) as StudioPlan } : {}),
    scenes,
    aspect: input.aspect,
    audio: input.audio,
    offset: input.offset,
    muted: input.muted === true,
    ...(input.aiLabel === "en" ? { aiLabel: "en" as const } : input.aiLabel === "fr" || input.aiLabel === true ? { aiLabel: "fr" as const } : {}),
    ...(input.cutaways ? { cutaways: (input.cutaways as StudioCutaway[]).map(({ id, at, seconds, visual, said, clip, pip }) =>
      ({ id, at, seconds, visual: visual.trim(), ...(said ? { said } : {}), ...(clip ? { clip } : {}), ...(pip ? { pip: true as const } : {}) })) } : {}),
    ...(input.pace ? { pace: cleanPace(input.pace) } : {}),
  });
}

/** The advanced render uses the same project and pinned sources as the native timeline. */
function productionNotes(story: StudioStory): string {
  const selected = new Set<string>(["remotion"]);
  const animationTechniques = new Set<StudioTechnique>();
  if (story.aspect === "vertical") selected.add("moneyprinter");
  if (story.audio) selected.add("paint-mv");
  for (const scene of story.scenes) {
    if (scene.technique) animationTechniques.add(scene.technique);
    if (scene.media) selected.add("shotcraft");
    selected.add(
      {
        editorial: "vox",
        draw: "hand-drawn",
        diagram: "remotion",
        type: "bang-motion",
        capture: "shotcraft",
      }[scene.style as "editorial" | "draw" | "diagram" | "type" | "capture"],
    );
  }
  return [
    "# Production du montage",
    editSheet(story),
    "Lis studio.json et conserve les médias et les repères de cette version. Identifie les prérequis avant un rendu spécialisé. Le rendu natif du Studio reste disponible pour chaque compte.",
    "Guide partagé pour tous les bots via video_workflow : phase direction pour la charte et le storyboard, montage pour le rythme et le rendu, validation pour la recette, livraison pour la page et la diffusion autorisée, integration pour les outils externes. Utilise skill_id pour lire la compétence pertinente sans l’ajouter au bot.",
    ...Array.from(animationTechniques, id => "- Animation du plan · " + id + ". Référence disponible avec video_workflow(" + id + ")."),
    ...videoWorkflows
      .filter((w) => selected.has(w.id))
      .map((w) => "- video_workflow(" + w.id + ") — " + w.use + " https://github.com/" + w.repo + "/tree/" + w.rev),
    "Pour un rendu avancé, travaille dans la bibliothèque du bot. Examine les premières, intermédiaires et dernières images puis vérifie le fichier exporté avec ffprobe.",
  ].join("\n\n");
}
/** The note of the video studio's autosaved draft version (shown as « Brouillon enregistré automatiquement »). */
export const STUDIO_DRAFT = "studio draft";

export function saveProject(name: string, story: StudioStory, ctx: Parameters<typeof publishPage>[1]) {
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
    escape(story.title) +
    "</title><style>body{max-width:48rem;margin:6vh auto;padding:1.5rem;background:#191b23;color:#fff;font:18px/1.5 system-ui}li{padding:.7rem}small{color:#b5b5c9}</style><h1>" +
    escape(story.title) +
    "</h1><ol>" +
    story.scenes.map((s) => "<li>" + escape(s.text) + " <small>" + s.seconds + " s</small></li>").join("") +
    "</ol>";
  return publishPage(
    {
      name,
      title: story.title,
      html,
      visibility: "private",
      files: [
        { path: "studio.json", content: JSON.stringify(story) },
        { path: "production.md", content: productionNotes(story) },
      ],
    },
    ctx,
    true,
  );
}

/** The project as stored for a page path (checked), or null. */
export function storedStory(botId: string, path: string): StudioStory | null {
  const file = pageFiles.get(botId, path, "studio.json");
  try { return file ? storyFor(botId, JSON.parse(file)) : null; } catch { return null; }
}

export function registerVideoStudio(api: Hono<any>) {
  registerStudioCaptionTranslation(api, storedStory);
  api.route("/studio-collection", studioCollection(join(config.dataDir, "studio-collection"), (userId) => !!userId && userId === ownerId()));
  // Generate a preview only. Applying it is an ordinary undoable edit with versioned autosave.
  api.post("/bots/:id/video-studio/score", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body.name !== "string" || !/^artifact-video-[a-f0-9-]{36}$/.test(body.name) ||
        !Number.isSafeInteger(body.version) || typeof body.brief !== "string" || body.brief.trim().length < 3 || body.brief.length > 700)
      return c.json({ error: refusalText(c, "Invalid project or music brief.") }, 400);
    const path = "artifacts/" + body.name + ".html";
    const page = pages.forPath(bot.id, path, config.publicUrl);
    if (!page || page.userId !== user.id || page.visibility !== "private") return c.notFound();
    const current = () => pageVersions.list(bot.id, path)[0]?.id === body.version;
    if (!current()) return c.json({ error: refusalText(c, "Outdated version.") }, 409);
    const story = storedStory(bot.id, path);
    if (!story) return c.notFound();
    const seconds = Math.max(story.scenes.reduce((n, s) => n + s.seconds, 0),
      ...(story.clips ?? []).map(clip => clip.start + clipLength(clip)));
    const take = await videoScore(body.brief, seconds, { bot, user, depth: 0, origin: "user", signal: c.req.raw.signal });
    if (!take.path) return c.json({ error: take.error }, 503);
    if (!current()) return c.json({ error: refusalText(c, "Outdated version.") }, 409);
    return c.json({ path: take.path });
  });
  // Review notes export: the project's markers (named or not) as CSV, for another tool or a client review.
  api.get("/bots/:id/video-studio/markers.csv", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const key = c.req.query("key") ?? "";
    const version = Number(c.req.query("version"));
    if (!/^[a-f0-9-]{36}$/.test(key) || !Number.isSafeInteger(version)) return c.json({ error: refusalText(c, "Invalid project.") }, 400);
    const path = "artifacts/artifact-video-" + key + ".html";
    const page = pages.forPath(bot.id, path, config.publicUrl);
    if (!page || page.userId !== user.id || page.visibility !== "private") return c.notFound();
    if (pageVersions.list(bot.id, path)[0]?.id !== version) return c.json({ error: refusalText(c, "Another version was saved. Reopen the edit.") }, 409);
    const story = storedStory(bot.id, path);
    if (!story) return c.notFound();
    return new Response(markersCsv(story.markers ?? []), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=\"markers.csv\"" },
    });
  });
  api.post("/bots/:id/video-studio/rough-cut", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body.key !== "string" || !/^[a-f0-9-]{36}$/.test(body.key) ||
      !Number.isSafeInteger(body.version)) return c.json({ error: refusalText(c, "Invalid project.") }, 400);
    const path = "artifacts/artifact-video-" + body.key + ".html";
    const page = pages.forPath(bot.id, path, config.publicUrl);
    const version = pageVersions.list(bot.id, path)[0];
    if (!page || page.userId !== user.id || page.visibility !== "private" || !version) return c.notFound();
    if (version.id !== body.version) return c.json({ error: refusalText(c, "Another version was saved. Reopen the edit.") }, 409);
    const file = pageFiles.get(bot.id, path, "studio.json");
    const story = file && storyFor(bot.id, JSON.parse(file));
    if (!story || !roughSource(story)) return c.json({ error: refusalText(c, "Derushing needs a single continuous rush.") }, 400);
    const strength = body.strength === undefined ? undefined : roughStrengths.find(s => s === body.strength);
    const redo = Array.isArray(body.redo) && body.redo.length <= 50 && body.redo.every((r: any) => r && Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
      ? body.redo.map((r: any) => ({ start: r.start, end: r.end })) : body.redo === undefined ? [] : null;
    if ((body.strength !== undefined && !strength) || !redo) return c.json({ error: refusalText(c, "Invalid setting.") }, 400);
    if (story.roughCut && !strength && !redo.length) return c.json(story.roughCut);
    if (!studioDesktopReady()) return c.json({ error: refusalText(c, "This edit needs a Linux desktop for the bot."), code: "desktop" }, 400);
    // A background job (studiorushtasks.ts): the editor follows it, can be left and reopened, and can cancel it.
    try {
      return c.json({ job: enqueueRoughCut(bot, user, body.key, body.version, roughSource(story)!.duration, strength, redo) }, 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, code: "busy" }, 409);
    }
  });
  api.post("/bots/:id/video-studio", async (c) => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: refusalText(c, "Bot not found.") }, 404);
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b.key !== "string" || !/^[a-f0-9-]{36}$/.test(b.key))
      return c.json({ error: refusalText(c, "Invalid project.") }, 400);
    const name = "artifact-video-" + b.key;
    const path = "artifacts/" + name + ".html";
    const prior = pages.forPath(bot.id, path, config.publicUrl);
    const result = (p: NonNullable<typeof prior>) => ({
      token: p.token,
      title: p.title,
      botId: bot.id,
      version: pageVersions.list(bot.id, path)[0]?.id,
    });
    if (prior && b.version == null) return c.json(result(prior));
    if (b.version != null && (!prior || pageVersions.list(bot.id, path)[0]?.id !== b.version))
      return c.json({ error: refusalText(c, "Another version was saved. Reopen the edit.") }, 409);
    if (b.rush && typeof b.rush === "object") {
      // A rush is read by Whisper (up to 5 minutes of speech): a background job whose result is the project to open.
      if (prior) return c.json(result(prior));
      if (!studioDesktopReady()) return c.json({ error: refusalText(c, "This edit needs a Linux desktop for the bot."), code: "desktop" }, 400);
      if (typeof b.rush.file !== "string" || !/^uploads\/[^/\\\x00-\x1f]{1,180}\.(mp4|mov|webm)$/i.test(b.rush.file) || !attachmentAt(bot.id, b.rush.file))
        return c.json({ error: refusalText(c, "Choose an MP4, MOV or WebM rush from the files sent to this bot.") }, 400);
      try {
        return c.json({ job: enqueueRushProject(bot, user, b.key, b.rush) }, 202);
      } catch (error) {
        return c.json({ error: (error as Error).message, code: "busy" }, 409);
      }
    }
    const story: StudioStory | null = storyFor(bot.id, b.story);
    if (!story)
      return c.json(
        { error: "Vérifie les médias et les repères. Le montage accepte 60 plans, 48 clips et 5 minutes." },
        400,
      );
    // A Design snapshot is optional, but when supplied its verified bytes must still be the selected input.
    if(b.designSeed!==undefined){
      const seed=b.designSeed,hash=seed?.sha256,source=seed?.path;
      if(typeof hash!=="string"||!/^[a-f0-9]{64}$/.test(hash)||typeof source!=="string"||!/^uploads\/[a-z0-9-]+-v[1-9][0-9]*-p[1-9][0-9]*-[a-f0-9]{64}\.png$/.test(source)||!source.endsWith(`-${hash}.png`)||!story.scenes.some(s=>s.media===source))return c.json({error:refusalText(c,"Invalid project.")},400);
      try{const item=attachmentAt(bot.id,source);if(!item||item.size<1||item.size>SOCIAL_LOCAL_MEDIA_MAX||createHash("sha256").update(readLibraryFile(bot.id,source)).digest("hex")!==hash)return c.json({error:refusalText(c,"Another version was saved. Reopen the edit.")},409);}catch{return c.json({error:refusalText(c,"Another version was saved. Reopen the edit.")},409);}
    }
    // The plan and its approval are changed by the plan route and the bot's plan tool only: a save keeps the stored one.
    const storedPlan = prior ? storedStory(bot.id, path)?.plan : undefined;
    if (storedPlan) story.plan = storedPlan; else delete story.plan;
    const before = prior ? pageVersions.list(bot.id, path)[0] : undefined;
    const published = saveProject(name, story, { bot, user });
    if (published.isError) return c.json({ error: published.content }, 400);
    // The editor autosaves (draft) and can keep a named version (note). Either replaces the previous autosaved draft,
    // so the history holds at most one draft on top of the real versions; a save without either stays as it was.
    const label = b.draft === true ? STUDIO_DRAFT : typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    const head = pageVersions.list(bot.id, path)[0];
    if (label && head && before && head.id !== before.id) {
      pageVersions.label(bot.id, path, head.id, label, "owner");
      if (before.note === STUDIO_DRAFT && before.author === "owner") pageVersions.drop(bot.id, path, before.id);
    }
    return c.json(result(pages.forPath(bot.id, path, config.publicUrl)!));
  });
}

export const videoRushTool: BuiltinTool = {
  spec: {
    name: "video_studio_from_rush",
    description: "Turn a video uploaded to this bot into one private editable clip with its original sound and automatic timed subtitles. Set rough_cut to suggest editable cuts and highlights for the owner to review. Acceptance is manual and the source stays intact. When requested, add one editable animated timeline (« frise animée ») using motion. Use this for a clip, Reel or Short based on an uploaded rush, instead of creating simulated captions or generating replacement footage. The user can correct the preview and export MP4.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "Exact uploads/ path of the rush from the chat attachment." },
        title: { type: "string" },
        start_seconds: { type: "number", minimum: 0 },
        duration_seconds: { type: "number", minimum: 0.5, maximum: 300, description: "Defaults to up to 30 seconds from the selected start." },
        aspect: { type: "string", enum: [...studioAspects], description: "Omit to match the source orientation." },
        language: { type: "string", description: "Language of the original speech, such as fr, en or auto." },
        rough_cut: { type: "boolean", description: "Analyze this rush and offer individually selectable cuts and highlights in the Studio." },
        motion: studioMotionSchema,
      },
      required: ["file"],
    },
  },
  group: "pages",
  activity: "filming",
  label: "Sous-titrer le rush",
  run: async (a, c) => {
    if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id) return { isError: true, content: "Le montage est réservé à la demande du propriétaire de ce bot." };
    return rushToolRun(c, a);
  },
};

export const videoStudioTool: BuiltinTool = {
  spec: {
    name: "video_studio_create",
    description:
      "Create one private editable multitrack video artifact in the current chat only when the user asks to create a video or montage. For questions about a video, answer normally. Plan a narrative with short captions, timed lyrics if provided, real user screenshots or clips, diagrams, drawing reveals and kinetic type. Do not invent images. The user can preview, edit and export the rendered movie in the studio. Make it look hand-crafted: per shot choose a transition (or a straight cut), a camera move for stills, a title style, and one look for the film — or set direction. To cut user rushes on the music: call video_studio_audio_rhythm on the soundtrack, then pass its beats with cut_on_beats, the rushes as scene media and mediaIn for each in-point. When talking to the user, name presets in plain words (fondu, Ken Burns, titre mot à mot), never field names. For editing decisions use video_workflow with phase montage. Read production.md for the shot timings and source in-points of the saved edit.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        aspect: { type: "string", enum: [...studioAspects] },
        compose_music: composeSchema,
        audio: { type: "string", description: "Soundtrack from this bot's uploads/ or audio/ library, including a WAV returned by VoiceStudio generate_speech." },
        motion: studioMotionSchema,
        captionStyle: { type: "string", enum: [...studioCaptionStyles], description: "Visual preset for timed subtitles, applied to preview and MP4." },
        ...montageProperties,
        mix: studioMixSchema,
        captions: {type:"array", description:"Optional independent subtitles, in seconds from timeline start. Preserve their precise timing unless asked to change it.", items:{
          type:"object", properties:{start:{type:"number"}, end:{type:"number"}, text:{type:"string",maxLength:180}}, required:["start","end","text"]}},
        aiLabel: { type: "boolean", description: "Show a small « Généré par IA » / « AI-generated » mention on the video and mark the exported MP4 as AI-made in its metadata. Set it when the montage contains generated images or clips, or when the user asks." },
        clips: {type:"array", maxItems: MAX_CLIPS, description:"Independent overlapping tracks in back-to-front order. Visual clips use images or silent video. Use audio clips for music or overlapping recorded voices.", items:{
          type:"object", properties:{id:{type:"string"},kind:{enum:["visual","audio"]},name:{type:"string"},path:{type:"string"},
          start:{type:"number",description:"Timeline placement in seconds."},inPoint:{type:"number",description:"Source trim start in seconds."},outPoint:{type:"number",description:"Source trim end in seconds."},
          levels:{type:"array", description:"Audio only. Linear volume automation at increasing source seconds t, gain 0 to 1 times the clip volume.",maxItems:32,
            items:{type:"object",properties:{t:{type:"number"},gain:{type:"number"}},required:["t","gain"]}},
          shape:{enum:[...clipShapes]},blend:{enum:[...clipBlends]},fit:{enum:["contain","cover"]},
          rotation:{type:"number", minimum:-360, maximum:360},flipX:{enum:[true]},flipY:{enum:[true]},
          crop:{type:"object", description:"Fractions to remove on the four edges before fitting. Leave at least 5% per axis.",
            properties:{left:{type:"number"},top:{type:"number"},right:{type:"number"},bottom:{type:"number"}}, required:["left","top","right","bottom"]},
          chroma:{type:"object",description:"Remove a background on a visual track. Color in #rrggbb, controls 0 to 1.",properties:{
            color:{type:"string"},tolerance:{type:"number"},softness:{type:"number"},spill:{type:"number"}},required:["color","tolerance","softness","spill"]},
          x:{type:"number"},y:{type:"number"},scale:{type:"number"},opacity:{type:"number"},volume:{type:"number"}},
          required:["id","kind","name","path","start","inPoint","outPoint"]}},
        scenes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              seconds: { type: "number" },
              style: { type: "string", enum: ["editorial", "draw", "diagram", "type", "capture"] },
              technique: { type: "string", enum: [...studioTechniques], description: "Optional animation for this shot. For Amethyst or Améthyste shorts use amethyst, one short phrase per scene, aspect vertical unless specified. The Studio renders it locally with the same timing in preview and export. Preserve it when revising other fields." },
              speech: { type:"object", description:"A recorded line on the named speaker's own track, starting at the shot boundary.", properties:{speaker:{type:"string"}, text:{type:"string"}, voice:{type:"string"}, path:{type:"string",description:"Existing audio/ or uploads/ clip in this bot's library."}}, required:["speaker","text","voice","path"] },
              media: { type: "string", description: "Optional existing uploads/ image or clip." },
              ...montageSceneProperties,
            },
            required: ["text", "seconds", "style"],
          },
        },
      },
      required: ["title", "scenes"],
    },
  },
  group: "pages",
  activity: "filming",
  label: "Studio vidéo",
  run: async (a, c) => {
    if (c.origin && c.origin !== "user")
      return { content: "Open the video studio in response to a user's creation request.", isError: true };
    const montage = montageArgs(a, Array.isArray(a.scenes) ? a.scenes.map((s) => ({ ...s, media: s?.media ?? "" })) : null);
    const story = storyFor(c.bot.id, {
      title: a.title,
      scenes: montage.scenes,
      look: montage.look,
      beats: a.beats,
      clips: a.clips,
      captions: a.captions,
      captionStyle: a.captionStyle ?? "editorial",
      mix: a.mix,
      motion: a.motion,
      aspect: a.aspect || (Array.isArray(montage.scenes) && montage.scenes[0]?.technique === "amethyst" ? "vertical" : "wide"),
      audio: a.audio ?? "",
      offset: 0,
      muted: false,
      aiLabel: aiLabelFor(a.aiLabel, c.user.locale),
    });
    if (!story)
      return {
        content: "Check the media paths and timing. Use 0.5–60 seconds per shot, up to 60 shots, 48 independent clips and 5 minutes overall.",
        isError: true,
      };
    if (a.compose_music !== undefined) {
      if (story.audio) return { isError: true, content: "Choose an audio file or compose music." };
      const error = await scoreStory(story, a.compose_music, c);
      if (error) return { isError: true, content: error };
    }
    const name = "artifact-video-" + randomUUID();
    const out = saveProject(name, story, c);
    if(!out.isError)offerVideoHandoff(c,name);
    return out.isError
      ? out
      : {
          content:
            "The private editable montage is open in the chat. Project " +
            name +
            ". For a requested finished Reel, Short or MP4, call video_studio_render with this name. " +
            out.content,
          summary: story.title,
        };
  },
};

export const updateVideoStudio: BuiltinTool = {
  ...videoStudioTool,
  spec: {
    name: "video_studio_update",
    description:
      "Update the current user's existing private video timeline. First read studio.json using page_source. Send changed fields only; when replacing scenes include the full ordered array. Read production.md for project-specific tools when an advanced render is requested.",
    inputSchema: {
      type: "object",
      properties: {
        ...videoStudioTool.spec.inputSchema.properties,
        replace_music: { type: "boolean", description: "Only if the owner asks to replace the current soundtrack." },
        name: { type: "string" },
        version: { type: "integer" },
        offset: { type: "number" },
        muted: { type: "boolean" },
      },
      required: ["name", "version"],
    },
  },
  run: async (a, c) => {
    if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id)
      return { content: "The video project can only be changed at its owner’s request.", isError: true };
    if (typeof a.name !== "string" || !/^artifact-video-[a-f0-9-]{36}$/.test(a.name))
      return { content: "Unknown video project.", isError: true };
    const path = "artifacts/" + a.name + ".html";
    const source = pageFiles.get(c.bot.id, path, "studio.json"),
      head = pageVersions.list(c.bot.id, path)[0];
    if (!source || !head) return { content: "Unknown video project.", isError: true };
    if (a.version !== head.id)
      return {
        content: "The timeline has changed. Read studio.json again. Current version: " + head.id,
        isError: true,
      };
    const original = JSON.parse(source);
    const { cut_on_beats: _cut, direction: _direction, ...fields } = a;
    const montage = montageArgs({ ...a, beats: a.beats ?? original.beats, look: a.look ?? original.look },
      Array.isArray(a.scenes) ? a.scenes.map((s) => ({ ...s, media: s?.media ?? "" })) : original.scenes, a.offset ?? original.offset);
    const story = storyFor(c.bot.id, {
      ...original,
      ...fields,
      look: montage.look,
      aiLabel: a.aiLabel === undefined ? original.aiLabel : aiLabelFor(a.aiLabel, c.user.locale),
      scenes: montage.scenes,
    });
    if (!story) return { content: "Invalid scenes or media.", isError: true };
    if (a.compose_music !== undefined) {
      if (a.audio !== undefined || (original.audio && a.replace_music !== true))
        return { isError: true, content: "A track already exists. Replace it only on explicit request." };
      const error = await scoreStory(story, a.compose_music, c);
      if (error) return { isError: true, content: error };
      if (pageVersions.list(c.bot.id, path)[0]?.id !== head.id)
        return { isError: true, content: "Timeline changed during composition. Reload it before applying " + story.audio };
    }
    const saved=saveProject(a.name,story,c);
    if(!saved.isError)offerVideoHandoff(c,a.name);
    return saved;
  },
};
