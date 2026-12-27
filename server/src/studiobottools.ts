/**
 * The bot's fine-grained control of an open studio timeline (F19): read the project, apply a list of operations as
 * one version (one undo step for the owner), look at a still of any frame, browse the catalogue of presets, effects
 * and transitions, and follow an export. Each change goes through the same validation as a save from the editor
 * (storyFor), never half-applied; a stale version is refused so that the bot reads again. The operations themselves
 * are in studioops.ts.
 */
import { checkMontage, type QualityKind, type QualityFix } from "./studioquality.js";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { BuiltinTool, ToolContext } from "./agent/tools.js";
import { pageFiles, pageVersions } from "./pagefiles.js";
import { saveProject, storyFor, type StudioStory } from "./videostudio.js";
import { offerVideoHandoff } from "./video-handoff.js";
import { applyOps, describeStory, OpError, type StudioOp } from "./studioops.js";
import { motionPresets, presetCategories, gridPlaces } from "./studiomotionpresets.js";
import { effectControls, studioEffectIds } from "./studioeffects.js";
import { studioTransitions } from "./studiopresets.js";
import { layerBackgrounds, layerEases, layerKinds, layerShapes, numericProps, colorProps, validLayers } from "./studiolayers.js";
import { validEffects } from "./studioeffects.js";
import { clipShapes, clipBlends, validClips, playable, clipLength } from "./studioclips.js";
import { platformSpecs, platformNames } from "./studioplatforms.js";
import { studioUnavailable } from "./studiounavailable.js";
import { studioCanvasSource } from "./studiocanvassource.js";
import { computerKind, listFiles, readLibraryFile, workspaceOf } from "./computer.js";
import { parseCube } from "./studiolut.js";
import { linuxExec } from "./linux.js";
import { latestExport, exportStatus } from "./studioqueue.js";

const projectName = /^artifact-video-[a-f0-9-]{36}$/;
const template = (name: string) => readFileSync(new URL("../templates/moneyprinter/" + name, import.meta.url), "utf8");

export function load(c: ToolContext, name: unknown, version?: unknown): { name: string; story: StudioStory; head: number } | { error: string } {
  if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id) return { error: "The video project can only be changed at its owner’s request." };
  if (typeof name !== "string" || !projectName.test(name)) return { error: "Unknown video project: pass the artifact-video-… name." };
  const path = "artifacts/" + name + ".html", head = pageVersions.list(c.bot.id, path)[0];
  const source = version === undefined ? pageFiles.get(c.bot.id, path, "studio.json")
    : pageVersions.get(c.bot.id, path, Number(version))?.files.find(f => f.file === "studio.json")?.content;
  const story = source ? storyFor(c.bot.id, JSON.parse(source)) : null;
  if (!head || !story) return { error: "Unknown video project or version." };
  return { name, story, head: head.id };
}

/** Which part of a refused montage is wrong, in words the bot can act on. */
function whyInvalid(s: StudioStory): string {
  const total = Math.max(s.scenes.reduce((n, c) => n + c.seconds, 0), ...(s.clips ?? []).map(c => c.start + clipLength(c)));
  if (s.scenes.some(c => !(c.seconds >= 0.5 && c.seconds <= 60))) return "Each shot lasts 0.5 to 60 seconds.";
  if (total > 300.0005) return "A film lasts 5 minutes at most.";
  if (!validClips(s.clips)) return "A picture or sound layer is invalid (path from this bot's uploads/ or audio/ library, times inside the file, x/y/opacity 0–1, scale 0.02–1, speed 0.25–4, rotation -360 to 360, chroma color #rrggbb and tolerance/softness/spill 0–1).";
  if (!validLayers(s.layers, total, validEffects)) return "A motion layer is invalid (see video_studio_catalog for kinds and properties; positions and sizes are shares of the frame, colours #rrggbb or @1–@3, children inside their group, the film is not lengthened by a layer, keyframe times inside the layer and rising).";
  if (!validEffects(s.effects) || s.clips?.some(c => c.effects && !validEffects(c.effects))) return "An effect is invalid (amount 0–1, speed 0–3, colours #rrggbb, 6 effects per item at most).";
  return "A value is out of range (check media paths, shot styles and transitions).";
}

export const studioReadTool: BuiltinTool = {
  spec: {
    name: "video_studio_read",
    description: "Read a studio project (shots, layers, ids, times). item gives one item in detail. Edit with video_studio_edit.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The artifact-video-… project name." }, item: { type: "string" } }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Lire le montage", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (typeof a.item === "string") {
      const shot = /^shot-(\d+)$/.exec(a.item);
      const item = shot ? p.story.scenes[Number(shot[1]) - 1] : p.story.clips?.find(x => x.id === a.item) ?? p.story.layers?.find(x => x.id === a.item);
      return item ? { content: JSON.stringify(item) } : { isError: true, content: `Not found: ${a.item}.` };
    }
    return { content: JSON.stringify(describeStory(p.story, p.head)) };
  },
};

const opSchema = {
  type: "object",
  description: "One operation. op: add_layer {layer}, add_clip {clip}, add_shot {index?, text, seconds}, update {id, set}, delete {id, ripple?: true closes the gap after a shot and moves everything laid after it}, caption_set {index, text?, start?, end?}, caption_delete {index}, captions_import {text: SRT or VTT content, replaces the subtitles}, duplicate {id, start?}, move {id, start | index for shots}, trim {id, start?, end? | seconds for shots}, split {id, at}, order {id, to: front|back|forward|backward}, keyframe {id, property, at, value, ease?}, delete_keyframe {id, property, at}, move_keyframe {id, property, at, to}, preset {preset, start, length?, place?, values?, backdrop?}, preset_update {id, values?, length?, place?}, break_apart {id}, effect_add {target: id|\"film\" (or an adjust layer), effect, amount?, color?, color2?, speed?, grade?: for effect \"grade\": sliders -1..1 among exposure, contrast, saturation, temperature, tint, highlights, shadows, whites, blacks, plus curves {master|r|g|b: [[x,y]…]}, hsl {red|orange|yellow|green|aqua|blue|purple|magenta: {h,s,l}}, wheels {lift|gamma|gain: {r,g,b,l}}, lut {path: uploads/x.cube, amount?}}, effect_set {target, index, amount?, grade? (merged; 0 resets a slider)...}, effect_remove {target, index}, batch {ids? | kind?, match?, set}, captions {set: {look, ink, accent, place, perLine, upper, emoji}}, brand {colors: [3 colours]}, film {set: {title, look}}, platform {platform: tiktok|reels|shorts|youtube|square|null — sets the export preset and the picture format}. Times are seconds of the film (at, start, end); set null to remove a property.",
  properties: { op: { type: "string" } },
  required: ["op"],
  additionalProperties: true,
};

/** The `.cube` files named by `grade.lut.path` of effect operations, read from the bot's library and turned into tables. */
function readLuts(ops: StudioOp[], botId: string): StudioOp[] {
  return ops.map(o => {
    const lut = (o as { grade?: { lut?: { path?: unknown; amount?: unknown } } })?.grade?.lut;
    if (!lut || typeof lut !== "object" || typeof lut.path !== "string") return o;
    if (!/^(uploads|audio|exports)\/[^\\]+\.cube$/i.test(lut.path) && !/^[^/\\]+\.cube$/i.test(lut.path)) throw new OpError(`"${lut.path}" is not a .cube file of the library.`);
    let text: string;
    try { text = readLibraryFile(botId, lut.path).toString("utf8"); } catch { throw new OpError(`The LUT file "${lut.path}" was not found in the library (video_studio_library lists the files).`); }
    let parsed: ReturnType<typeof parseCube>;
    try { parsed = parseCube(text, lut.path.split("/").pop()!.replace(/\.cube$/i, "")); } catch (e) { throw new OpError(`LUT ${lut.path}: ${(e as Error).message}`); }
    return { ...o, grade: { ...(o as unknown as { grade: object }).grade, lut: { ...parsed, ...(typeof lut.amount === "number" ? { amount: lut.amount } : {}) } } } as StudioOp;
  });
}

export const studioEditTool: BuiltinTool = {
  spec: {
    name: "video_studio_edit",
    description: "Edit a studio project with operations applied as ONE undoable version. Read it first and pass its version; group all requested changes in one call. On a stale version read again and retry once. Tell the user in one plain sentence what changed.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        version: { type: "integer", description: "The version returned by video_studio_read (or by the previous edit)." },
        operations: { type: "array", minItems: 1, maxItems: 60, items: opSchema },
      },
      required: ["name", "version", "operations"],
    },
  },
  group: "pages", activity: "filming", label: "Modifier le montage",
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (a.version !== p.head) return { isError: true, content: `The timeline has changed (current version ${p.head}). Read it again with video_studio_read, then retry once; if it changes again, ask the user.` };
    let result: { story: StudioStory; done: string[] };
    try { result = applyOps(p.story, readLuts(a.operations as StudioOp[], c.bot.id), () => "b" + randomUUID().slice(0, 8)); }
    catch (e) { return { isError: true, content: e instanceof OpError ? e.message : "The operations could not be applied. Nothing was changed." }; }
    const checked = storyFor(c.bot.id, result.story);
    if (!checked) return { isError: true, content: "The result was refused: " + whyInvalid(result.story) + " Nothing was changed." };
    const out = saveProject(p.name, checked, c);
    if (out.isError) return out;
    offerVideoHandoff(c,p.name);
    const head = pageVersions.list(c.bot.id, "artifacts/" + p.name + ".html")[0]?.id;
    return { summary: result.done.length === 1 ? result.done[0] : `${result.done.length} changes`, content: `Saved as version ${head}. ${result.done.join(" ")}` };
  },
};

export const studioCatalogTool: BuiltinTool = {
  spec: {
    name: "video_studio_catalog",
    description: "Catalogue for video_studio_edit: presets, effects, transitions, layer kinds, properties, easings, and the export presets of each platform (size, frame rate, loudness, safe area). Name them to the user in plain words, never by id.",
    inputSchema: { type: "object", properties: { category: { type: "string", enum: [...presetCategories], description: "Only the presets of this category." } } },
  },
  group: "pages", activity: "filming", label: "Catalogue du studio", parallel: true,
  run: async a => ({ content: JSON.stringify({
    presets: motionPresets.filter(p => !a.category || p.category === a.category).map(p => ({ id: p.id, category: p.category, length: p.length, place: p.place,
      inputs: Object.fromEntries(Object.entries(p.inputs).map(([k, i]) => [k, i.kind === "number" ? `${i.kind} ${i.min}–${i.max} (default ${i.default})` : `${i.kind} (default ${JSON.stringify(i.default)})`])) })),
    unavailable: studioUnavailable.map(u => ({ id: u.id, available: false, reason: u.reason })),
    platforms: Object.fromEntries(Object.entries(platformSpecs).map(([id, p]) => [id, { name: platformNames[id as keyof typeof platformNames], size: `${p.width}x${p.height}`, fps: p.fps, videoKbps: p.videoKbps, audioKbps: p.audioKbps, loudnessLufs: p.loudness, truePeakDb: p.truePeak, maxSeconds: p.maxSeconds, safe: p.safe }])),
    places: gridPlaces, effects: studioEffectIds.map(id => ({ id, controls: effectControls[id] })), transitions: studioTransitions,
    audioClips: { levels: "1–32 increasing {t, gain} points in source seconds. Linear, gain 0–1 multiplies volume. Set null to clear." },
    visualClips: { crop: "fractions {left, top, right, bottom}, retain 5% minimum on both axes", shape: clipShapes, blend: clipBlends, mirror: ["flipX", "flipY"], rotation: "degrees -360 to 360, animatable",
      chroma: { color: "#00ff00", tolerance: 0.22, softness: 0.15, spill: 0.5 }, usage: "Set on a visual clip, controls 0–1. Use null to clear. Check the edges in a still." },
    layers: { kinds: layerKinds, shapes: layerShapes, backgrounds: layerBackgrounds, animatable: [...numericProps, ...colorProps], eases: layerEases,
      notes: "x, y: anchor position (0–1 of the frame); w, h: box size (share of frame width / height); size: text height (share of frame height); colours #rrggbb or @1 @2 @3 (brand); progress 0–1 with reveal letters|words|rise|wipe; trim 0–1 draws an outline; children of a group use its clock (start relative to the group)." },
  }) }),
};

export const studioStillTool: BuiltinTool = {
  spec: {
    name: "video_studio_still",
    description: "One frame of a project as JPEG, to check your work.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, time: { type: "number", minimum: 0, description: "Seconds of the film." }, version: { type: "integer" } }, required: ["name", "time"] },
  },
  group: "computer", activity: "filming", label: "Image du montage",
  run: async (a, c) => {
    if (computerKind() !== "linux") return { isError: true, content: "Stills need the bot's Linux computer." };
    const p = load(c, a.name, a.version);
    if ("error" in p) return { isError: true, content: p.error };
    const story = playable(p.story), total = Math.max(story.scenes.reduce((n, s) => n + s.seconds, 0), ...(story.clips ?? []).map(x => x.start + clipLength(x)));
    const time = Math.max(0, Math.min(total - 1 / 30, Number(a.time) || 0));
    const spec = story.platform ? platformSpecs[story.platform] : null;
    // A still at a reduced size: enough to judge the frame, and quick to send.
    const [width, height] = spec ? [spec.width / 2, spec.height / 2] : story.aspect === "wide" ? [960, 540] : story.aspect === "square" ? [720, 720] : story.aspect === "portrait" ? [540, 675] : [540, 960];
    const input = JSON.stringify({ bot: c.bot.id, story, time, width, height, javascript: studioCanvasSource(), "frames.py": template("frames.py"), "render.py": template("render.py") });
    const out = await linuxExec(c.bot.id, c.bot.userId, workspaceOf(c.bot.id), ["python3", "-I", "-B", "-c", template("still.py")], 120,
      { input, binary: true, maxBytes: 8_000_000, signal: c.signal });
    const data = Buffer.isBuffer(out.raw) ? out.raw : Buffer.alloc(0);
    if (out.code !== 0 || data.length < 100) return { isError: true, content: "The still could not be drawn. Check the project's media, then retry." };
    return { summary: `Image à ${time.toFixed(1)} s`, content: [{ type: "text", text: `Frame at ${time.toFixed(2)} s of version ${a.version ?? p.head}.` }, { type: "image", mediaType: "image/jpeg", data: data.toString("base64") }] };
  },
};

export const studioRenderStatusTool: BuiltinTool = {
  spec: {
    name: "video_studio_render_status",
    description: "Status of an MP4 export: queued, rendering, ready or failed.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, version: { type: "integer" } }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Suivre l’export", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name, a.version);
    if ("error" in p) return { isError: true, content: p.error };
    const job = latestExport(c.bot, p.name, typeof a.version === "number" ? a.version : p.head, c.thread ?? 0);
    if (!job) return { content: "No export of this version yet. Start one with video_studio_render." };
    const st = exportStatus(job);
    return { content: JSON.stringify({ state: st.state, file: st.file?.path, error: st.error }) };
  },
};


export const studioRestoreTool: BuiltinTool = {
  spec: {
    name: "video_studio_restore",
    description: "Go back to an earlier version of a studio project: that version is saved again as the newest one, so nothing is lost and the owner can undo it. Read the project first to know its current version; versions are listed in the project's history.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, version: { type: "integer", description: "The version to bring back." }, current: { type: "integer", description: "The newest version you read (refused if it changed since)." } }, required: ["name", "version", "current"] },
  },
  group: "pages", activity: "filming", label: "Revenir à une version",
  run: async (a, c) => {
    const head = load(c, a.name);
    if ("error" in head) return { isError: true, content: head.error };
    if (a.current !== head.head) return { isError: true, content: `The timeline has changed (current version ${head.head}). Read it again with video_studio_read, then retry once.` };
    if (a.version === head.head) return { isError: true, content: "That is already the newest version." };
    const old = load(c, a.name, a.version);
    if ("error" in old) return { isError: true, content: old.error };
    const out = saveProject(old.name, old.story, c);
    if (out.isError) return out;
    offerVideoHandoff(c,old.name);
    const now = pageVersions.list(c.bot.id, "artifacts/" + old.name + ".html")[0]?.id;
    return { summary: `Version ${a.version} rétablie`, content: `Version ${a.version} saved again as version ${now}.` };
  },
};

export const studioLibraryTool: BuiltinTool = {
  spec: {
    name: "video_studio_library",
    description: "List the bot's own media that can go into a studio project: pictures and videos (uploads/) and sounds (audio/), newest first. Use the returned path in video_studio_edit add_clip or as a shot's media.",
    inputSchema: { type: "object", properties: { folder: { type: "string", enum: ["uploads", "audio"], description: "Only this folder." } } },
  },
  group: "pages", activity: "filming", label: "Médias du studio", parallel: true,
  run: async (a, c) => {
    if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id) return { isError: true, content: "The library can only be read at its owner’s request." };
    const folders = a.folder === "uploads" || a.folder === "audio" ? [a.folder] : ["uploads", "audio"];
    const files = folders.flatMap(f => listFiles(c.bot.id, f).filter(e => !e.dir).slice(0, 100).map(e => ({ path: `${f}/${e.name}`, bytes: e.size })));
    return { content: JSON.stringify({ files, note: files.length >= 100 ? "Showing the 100 newest per folder." : undefined }) };
  },
};

const qualityText: Record<QualityKind, string> = {
  black: "A black picture lasts half a second or more.", frozen: "A video freezes for a second or more.",
  covered: "Captions or titles sit under the platform's buttons (see the safe zone in video_studio_catalog).",
  gap: "More than 2 s of silence between two spoken passages.", hook: "Nothing happens in the first second (no speech, text or motion).",
  slideshow: "The film reads as a slideshow (still pictures, no camera move).", length: "The film is longer than the platform usually allows.",
  loudness: "No export preset is chosen, so the loudness target is not applied.",
};
const qualityFix: Partial<Record<QualityFix, string>> = {
  platform: 'Apply an export preset: video_studio_edit {op:"platform", platform:"tiktok"|"reels"|"shorts"|"youtube"|"square"}.',
  cameraMoves: 'Give still shots a camera move: video_studio_edit {op:"update", id:"shot-N", set:{camera:"ken-burns"|"push-in"}}.',
  animatedCaptions: "Switch to animated word captions, which sit higher than classic subtitles.",
};

export const studioCheckTool: BuiltinTool = {
  spec: {
    name: "video_studio_check",
    description: "Quality check of a montage before export: covered captions, speech gaps, weak hook, slideshow risk, length, missing export preset. " +
      "Reads the timeline only; black or frozen pictures need sampled frames and are checked in the editor. Nothing blocks the export: these are warnings.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The artifact-video-… project name." } }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Contrôler le montage", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    const problems = checkMontage(p.story).map(x => ({ kind: x.kind, atSeconds: Math.round(x.time * 100) / 100, severity: x.severity, problem: qualityText[x.kind],
      ...(x.score !== undefined ? { score: x.score } : {}), ...(x.fix && qualityFix[x.fix] ? { fix: qualityFix[x.fix] } : {}) }));
    return { content: JSON.stringify({ version: p.head, ok: !problems.some(x => x.severity === "warning"), problems, notChecked: ["black pictures", "frozen video", "audio loudness of the real export"] }) };
  },
};

export const studioBotTools: BuiltinTool[] = [studioReadTool, studioEditTool, studioCatalogTool, studioRestoreTool, studioLibraryTool, studioCheckTool];
export const studioLinuxTools: BuiltinTool[] = [studioStillTool, studioRenderStatusTool];
