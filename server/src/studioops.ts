/**
 * Fine-grained operations of a bot on a studio timeline (F19): add, duplicate, delete, move, trim, split and reorder
 * shots, picture and sound layers and motion layers; set their properties; add, move or delete keyframes with easing;
 * place, rebuild or break apart a preset of the catalogue; add, adjust or remove effects; change transitions, the
 * brand colours, the film's look or its word captions; and the same change on several items at once.
 *
 * Operations are applied in order to a copy of the montage: the first one that cannot be done stops everything and
 * nothing is saved (the caller then validates the result with the same checks as a save from the editor, and saves it
 * as one version, so the owner undoes the whole message in one step). Errors are plain English for the bot to fix.
 * There is no free-form scripting: only these operations exist.
 */
import type { StudioStory } from "./videostudio.js";
import { clipLength, MAX_PROJECT_SECONDS, type StudioClip } from "./studioclips.js";
import { colorProps, layerFamily, numericProps, type StudioLayer, type StudioLayerKey } from "./studiolayers.js";
import { cleanGrade, effectDefaults, gradeKeys, hueBands, validGrade, wheelNames, type StudioGrade, studioEffectIds, type StudioEffect, type StudioEffectId } from "./studioeffects.js";
import { buildPreset, placementOf, type GridPlace } from "./studiomotionpresets.js";
import { parseSubtitleText, type ParsedCue } from "./studiosubtitleparse.js";
import { platformSpecs, safeAreaOf, studioPlatforms, type StudioPlatform } from "./studioplatforms.js";
import { studioTransitions, studioLooks, studioCameras, studioTextStyles } from "./studiopresets.js";

export type StudioOp = Record<string, any> & { op: string };
export class OpError extends Error {}
function fail(message: string): never { throw new OpError(message); }
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: unknown, name: string): number => typeof v === "number" && Number.isFinite(v) ? v : fail(`"${name}" must be a number.`);
const shotsLength = (s: StudioStory) => s.scenes.reduce((n, c) => n + c.seconds, 0);
export const filmLength = (s: StudioStory) => Math.max(shotsLength(s), ...(s.clips ?? []).map(c => c.start + clipLength(c)));

type Found =
  | { kind: "shot"; index: number }
  | { kind: "clip"; clip: StudioClip }
  | { kind: "layer"; layer: StudioLayer };
function find(s: StudioStory, id: unknown): Found {
  if (typeof id !== "string" || !id) return fail(`"id" is required (an id from video_studio_read, such as shot-1, a clip id or a layer id).`);
  const shot = /^shot-(\d+)$/.exec(id);
  if (shot) {
    const index = Number(shot[1]) - 1;
    return s.scenes[index] ? { kind: "shot", index } : fail(`Not found: ${id}. The film has ${s.scenes.length} shots; read the project again.`);
  }
  const clip = s.clips?.find(c => c.id === id);
  if (clip) return { kind: "clip", clip };
  const layer = s.layers?.find(l => l.id === id);
  if (layer) return { kind: "layer", layer };
  return fail(`Not found: ${id}. It may have been deleted; read the project again with video_studio_read.`);
}
/** Where a layer starts in film seconds (its group's starts added). */
export function absoluteStart(s: StudioStory, l: StudioLayer): number {
  let at = l.start, parent = l.parent;
  while (parent) { const p = s.layers!.find(x => x.id === parent)!; at += p.start; parent = p.parent; }
  return at;
}
const shotStart = (s: StudioStory, index: number) => s.scenes.slice(0, index).reduce((n, c) => n + c.seconds, 0);

/** Properties a bot may set, per item kind (anything else is refused by name). */
const layerSettable = new Set(["name", "start", "length", "off", "x", "y", "w", "h", "ax", "ay", "scale", "rotation", "opacity", "blend", "mask", "maskInvert",
  "text", "font", "weight", "size", "color", "align", "upper", "reveal", "progress", "count", "shape", "sides", "radius", "fill", "stroke", "strokeWidth",
  "trim", "points", "bg", "speed", "seed", "pulse"]);
const clipSettable = new Set(["name", "start", "inPoint", "outPoint", "x", "y", "scale", "opacity", "volume", "balance", "levels", "fit", "crop", "shape", "blend", "flipX", "flipY", "rotation", "chroma", "off", "speed", "pitch"]);
const shotSettable = new Set(["text", "seconds", "style", "media", "transition", "camera", "textStyle", "focus", "mediaIn"]);

function setFields(target: Record<string, unknown>, set: unknown, allowed: Set<string>, what: string) {
  if (!set || typeof set !== "object" || Array.isArray(set)) fail(`"set" must be an object of properties for the ${what}.`);
  for (const [k, v] of Object.entries(set as Record<string, unknown>)) {
    if (!allowed.has(k)) fail(`The ${what} has no settable property "${k}". Allowed: ${[...allowed].join(", ")}.`);
    if (v === null || v === false && (k === "off" || k === "upper" || k === "maskInvert" || k === "pitch" || k === "flipX" || k === "flipY")) delete target[k];
    else target[k] = v;
  }
}

function update(s: StudioStory, f: Found, set: unknown) {
  if (f.kind === "layer") {
    setFields(f.layer as unknown as Record<string, unknown>, set, layerSettable, "layer");
    // Setting a property directly on a preset group's child is fine; a group keeps its preset until broken apart.
  } else if (f.kind === "clip") setFields(f.clip as unknown as Record<string, unknown>, set, clipSettable, "clip");
  else {
    const scene = s.scenes[f.index] as unknown as Record<string, unknown>;
    setFields(scene, set, shotSettable, "shot");
    if (scene.transition !== undefined && !(studioTransitions as readonly string[]).includes(String(scene.transition))) fail(`Unknown transition. Use one of: ${studioTransitions.join(", ")}.`);
    if (scene.camera !== undefined && !(studioCameras as readonly string[]).includes(String(scene.camera))) fail(`Unknown camera move. Use one of: ${studioCameras.join(", ")}.`);
    if (scene.textStyle !== undefined && !(studioTextStyles as readonly string[]).includes(String(scene.textStyle))) fail(`Unknown title style. Use one of: ${studioTextStyles.join(", ")}.`);
  }
}

function addKey(s: StudioStory, f: Found, o: StudioOp) {
  const at = num(o.at, "at");
  if (f.kind === "shot") fail("Shots have no keyframes; animate a layer instead.");
  if (f.kind === "clip") {
    const c = f.clip;
    if (c.kind !== "visual") fail("Only picture layers have keyframes.");
    if (!["x", "y", "scale", "opacity", "rotation"].includes(o.property)) fail(`Picture layers animate x, y, scale, opacity and rotation.`);
    if (at < c.start || at > c.start + clipLength(c)) fail(`The time ${at} s is outside the clip (${r3(c.start)}–${r3(c.start + clipLength(c))} s).`);
    const t = r3(c.inPoint + (at - c.start) * (c.speed ?? 1));
    const keys = (c.keys ?? []).filter(k => Math.abs(k.t - t) > 0.0005 || (Object.assign(k, { [o.property]: num(o.value, "value") }), false));
    const same = (c.keys ?? []).find(k => Math.abs(k.t - t) <= 0.0005);
    c.keys = [...keys, same ?? { t, [o.property]: num(o.value, "value") }].sort((a, b) => a.t - b.t);
    return;
  }
  const l = f.layer, local = r3(at - absoluteStart(s, l));
  if (local < 0 || local > l.length + 0.0005) fail(`The time ${at} s is outside the layer (${r3(absoluteStart(s, l))}–${r3(absoluteStart(s, l) + l.length)} s).`);
  const p = o.property;
  if (!(numericProps as readonly string[]).includes(p) && !(colorProps as readonly string[]).includes(p))
    fail(`"${p}" cannot be animated. Numbers: ${numericProps.join(", ")}; colours: ${colorProps.join(", ")}.`);
  const key: StudioLayerKey = { p, t: Math.min(l.length, local), v: o.value, ...(o.ease ? { e: o.ease } : {}) };
  const others = (l.keys ?? []).filter(k => !(k.p === p && Math.abs(k.t - key.t) < 0.0005));
  l.keys = sortKeys([...others, key]);
}
const sortKeys = (keys: StudioLayerKey[]) => {
  const names = [...new Set(keys.map(k => k.p))];
  return names.flatMap(p => keys.filter(k => k.p === p).sort((a, b) => a.t - b.t));
};

function removeKey(s: StudioStory, f: Found, o: StudioOp, move?: number) {
  const at = num(o.at, "at");
  if (f.kind === "clip") {
    const c = f.clip, t = c.inPoint + (at - c.start) * (c.speed ?? 1);
    const key = c.keys?.find(k => Math.abs(k.t - t) < 0.02) ?? fail(`No keyframe of ${c.id} at ${at} s.`);
    if (move === undefined) c.keys = c.keys!.filter(k => k !== key);
    else key.t = r3(c.inPoint + (move - c.start) * (c.speed ?? 1));
    if (c.keys && !c.keys.length) delete c.keys; else c.keys?.sort((a, b) => a.t - b.t);
    return;
  }
  if (f.kind !== "layer") fail("Shots have no keyframes.");
  const l = (f as { layer: StudioLayer }).layer, local = at - absoluteStart(s, l);
  const key = l.keys?.find(k => k.p === o.property && Math.abs(k.t - local) < 0.02) ?? fail(`No keyframe of "${o.property}" at ${at} s on ${l.id}.`);
  if (move === undefined) l.keys = l.keys!.filter(k => k !== key);
  else key.t = r3(Math.max(0, Math.min(l.length, move - absoluteStart(s, l))));
  if (l.keys && !l.keys.length) delete l.keys; else l.keys = sortKeys(l.keys!);
}

function effectsOf(s: StudioStory, target: unknown): { list: StudioEffect[] | undefined; save: (list: StudioEffect[] | undefined) => void } {
  if (target === "film") return { list: s.effects, save: list => { if (list?.length) s.effects = list; else delete s.effects; } };
  const f = find(s, target);
  if (f.kind === "shot") fail("Effects go on the film, a picture layer or a motion layer (an adjustment layer changes everything below it).");
  const item = (f.kind === "clip" ? f.clip : (f as { layer: StudioLayer }).layer) as { effects?: StudioEffect[] };
  if (f.kind === "clip" && f.clip.kind !== "visual") fail("Effects go on picture layers, not sounds.");
  return { list: item.effects, save: list => { if (list?.length) item.effects = list; else delete item.effects; } };
}

function presetLayers(s: StudioStory, o: StudioOp, gid: string) {
  const built = buildPreset({ id: o.preset, start: num(o.start ?? 0, "start"), length: o.length, place: o.place as GridPlace | undefined, values: o.values,
    backdrop: o.backdrop === true, seed: typeof o.seed === "number" ? o.seed : undefined }, gid, safeAreaOf(s.platform));
  if ("error" in built) fail(built.error);
  const layers = (built as { layers: StudioLayer[] }).layers;
  const end = layers[0].start + layers[0].length, total = filmLength(s);
  // Too long for the space left in the film: the hold shrinks first.
  if (end > total + 0.0005) {
    const room = r3(total - layers[0].start);
    if (room < 0.3) fail(`The film ends at ${r3(total)} s: start the preset earlier.`);
    return presetLayers(s, { ...o, length: room }, gid);
  }
  return layers;
}

function splitItem(s: StudioStory, f: Found, at: number, newId: () => string) {
  if (f.kind === "shot") {
    const start = shotStart(s, f.index), scene = s.scenes[f.index], cut = r3(at - start);
    if (cut < 0.5 || scene.seconds - cut < 0.5) fail("A split must leave at least 0.5 s on each side of the shot.");
    const second = { ...scene, seconds: r3(scene.seconds - cut), ...(/\.(mp4|webm|mov)$/i.test(scene.media) ? { mediaIn: r3((scene.mediaIn ?? 0) + cut) } : {}) };
    delete (second as { transition?: unknown }).transition;
    s.scenes.splice(f.index, 1, { ...scene, seconds: cut }, second);
    return "shot-" + (f.index + 2);
  }
  if (f.kind === "clip") {
    const c = f.clip, end = c.start + clipLength(c);
    if (at <= c.start + 0.04 || at >= end - 0.04) fail(`Split inside the clip (${r3(c.start)}–${r3(end)} s).`);
    const source = r3(c.inPoint + (at - c.start) * (c.speed ?? 1));
    const second: StudioClip = { ...structuredClone(c), id: newId(), start: r3(at), inPoint: source };
    c.outPoint = source;
    s.clips!.splice(s.clips!.indexOf(c) + 1, 0, second);
    return second.id;
  }
  const l = (f as { layer: StudioLayer }).layer, local = r3(at - absoluteStart(s, l));
  if (l.kind === "group") fail("Groups cannot be split; split their layers after breaking the preset apart.");
  if (local <= 0.04 || local >= l.length - 0.04) fail("Split inside the layer.");
  const second: StudioLayer = { ...structuredClone(l), id: newId(), start: r3(l.start + local), length: r3(l.length - local) };
  if (second.keys) { second.keys = second.keys.filter(k => k.t >= local).map(k => ({ ...k, t: r3(k.t - local) })); if (!second.keys.length) delete second.keys; }
  l.length = local;
  if (l.keys) { l.keys = l.keys.filter(k => k.t <= local); if (!l.keys.length) delete l.keys; }
  s.layers!.splice(s.layers!.indexOf(l) + 1, 0, second);
  return second.id;
}

/** Applies the operations to a copy of `story`; returns the new montage and one short sentence per operation. */
export function applyOps(story: StudioStory, ops: StudioOp[], newId: () => string): { story: StudioStory; done: string[] } {
  if (!Array.isArray(ops) || !ops.length) fail(`"operations" must be a list of 1 to 60 operations.`);
  if (ops.length > 60) fail("At most 60 operations per call.");
  const s: StudioStory = structuredClone(story);
  const done: string[] = [];
  ops.forEach((o, i) => {
    try { done.push(applyOne(s, o, newId)); }
    catch (e) { throw new OpError(`Operation ${i + 1} (${o?.op ?? "?"}): ${(e as Error).message} Nothing was changed.`); }
  });
  for (const key of ["layers", "clips"] as const) if ((s[key] as unknown[] | undefined)?.length === 0) delete s[key];
  return { story: s, done };
}

/** Same rule as the editor's ripple delete (web studioTimelineEdit.ts): before [a, b] stays, inside collapses to a, after moves back. */
function rippleOut(s: StudioStory, a: number, b: number) {
  const f = (t: number) => r3(t < a ? t : t < b ? a : t - (b - a));
  if (s.clips) s.clips = s.clips.map(c => c.start >= b ? { ...c, start: f(c.start) } : c);
  if (s.captions) s.captions = s.captions.map(c => ({ ...c, start: f(c.start), end: f(c.end) })).filter(c => c.end - c.start >= 0.1 - 1e-9);
  if (s.words) s.words = s.words.map(w => ({ ...w, start: f(w.start), end: f(w.end) })).filter(w => w.end > w.start);
  if (s.markers) {
    const seen = new Set<number>();
    s.markers = s.markers.map(m => typeof m === "number" ? { t: f(m) } : { ...m, t: f(m.t) }).filter(m => { if (seen.has(m.t)) return false; seen.add(m.t); return true; }).sort((a, b) => a.t - b.t);
  }
  if (s.audio && s.offset >= b) s.offset = f(s.offset);
  if (s.layers) {
    const dropped = new Set<string>();
    const moved = s.layers.map(l => {
      if (l.parent) return l;
      const start = f(l.start), end = f(l.start + l.length);
      if (end - start < 0.1) { dropped.add(l.id); return l; }
      return { ...l, start, length: r3(end - start) };
    });
    s.layers = moved.filter(l => !dropped.has(l.id) && !(l.parent && dropped.has(l.parent)));
    if (!s.layers.length) delete s.layers;
  }
}

export function parseSubtitles(text: string): ParsedCue[] {
  try { return parseSubtitleText(text); } catch (e) { return fail((e as Error).message); }
}

function applyOne(s: StudioStory, o: StudioOp, newId: () => string): string {
  if (!o || typeof o !== "object" || typeof o.op !== "string") fail(`Each operation needs "op".`);
  switch (o.op) {
    case "add_layer": {
      const l = { ...(o.layer ?? fail(`"layer" is required.`)) } as StudioLayer;
      l.id = typeof l.id === "string" && l.id ? l.id : newId();
      if ((s.layers ?? []).some(x => x.id === l.id) || s.clips?.some(c => c.id === l.id)) fail(`The id ${l.id} is already used.`);
      if (typeof l.length !== "number") l.length = Math.min(3, Math.max(0.1, filmLength(s) - (l.start ?? 0)));
      if (typeof l.start !== "number") l.start = 0;
      if (!l.parent && l.start + l.length > filmLength(s) + 0.0005) fail(`The film lasts ${r3(filmLength(s))} s: the layer must end by then (it cannot make the film longer).`);
      s.layers = [...(s.layers ?? []), l];
      return `Added ${l.kind} layer ${l.id} at ${r3(l.start)} s for ${r3(l.length)} s.`;
    }
    case "add_clip": {
      const c = { ...(o.clip ?? fail(`"clip" is required.`)) } as StudioClip;
      c.id = typeof c.id === "string" && c.id ? c.id : newId();
      if (s.clips?.some(x => x.id === c.id) || s.layers?.some(x => x.id === c.id)) fail(`The id ${c.id} is already used.`);
      if (typeof c.name !== "string") c.name = String(c.path ?? "").split("/").pop() || "Media";
      s.clips = [...(s.clips ?? []), c];
      if (filmLength(s) > MAX_PROJECT_SECONDS + 0.0005) fail("A film lasts 5 minutes at most.");
      return `Added ${c.kind} layer ${c.id} from ${c.path} at ${r3(c.start)} s.`;
    }
    case "add_shot": {
      const at = Math.min(s.scenes.length, Math.max(0, Math.floor(o.index ?? s.scenes.length)));
      s.scenes.splice(at, 0, { text: String(o.text ?? ""), seconds: o.seconds ?? 3, style: o.style ?? "editorial", media: o.media ?? "" } as StudioStory["scenes"][number]);
      return `Added shot ${at + 1}.`;
    }
    case "update": {
      const f = find(s, o.id);
      update(s, f, o.set);
      return `Changed ${o.id}: ${Object.keys(o.set ?? {}).join(", ")}.`;
    }
    case "delete": {
      const f = find(s, o.id);
      if (f.kind === "shot") {
        if (s.scenes.length < 2) fail("A film keeps at least one shot.");
        if (o.ripple === true) rippleOut(s, shotStart(s, f.index), shotStart(s, f.index) + s.scenes[f.index].seconds);
        s.scenes.splice(f.index, 1);
      }
      else if (f.kind === "clip") s.clips = s.clips!.filter(c => c !== f.clip);
      else {
        const family = layerFamily(s.layers!, f.layer.id);
        s.layers = s.layers!.filter(l => !family.has(l.id));
        for (const l of s.layers) if (l.mask && family.has(l.mask)) { delete l.mask; delete l.maskInvert; }
      }
      return `Deleted ${o.id}${o.ripple === true && f.kind === "shot" ? " and closed the gap" : ""}.`;
    }
    case "duplicate": {
      const f = find(s, o.id);
      if (f.kind === "shot") { s.scenes.splice(f.index + 1, 0, structuredClone(s.scenes[f.index])); return `Duplicated ${o.id} as shot-${f.index + 2}.`; }
      if (f.kind === "clip") {
        const copy = { ...structuredClone(f.clip), id: newId(), ...(typeof o.start === "number" ? { start: o.start } : {}) };
        s.clips!.splice(s.clips!.indexOf(f.clip) + 1, 0, copy);
        return `Duplicated ${o.id} as ${copy.id}.`;
      }
      const family = [...layerFamily(s.layers!, f.layer.id)], ids = new Map(family.map(id => [id, id === f.layer.id ? newId() : ""]));
      const top = ids.get(f.layer.id)!;
      for (const id of family) if (id !== f.layer.id) ids.set(id, top + "-" + id.slice(-12).replace(/^[^\w]+/, ""));
      const copies = s.layers!.filter(l => ids.has(l.id)).map(l => ({ ...structuredClone(l), id: ids.get(l.id)!,
        ...(l.parent && ids.has(l.parent) ? { parent: ids.get(l.parent)! } : {}), ...(l.mask && ids.has(l.mask) ? { mask: ids.get(l.mask)! } : {}),
        ...(l.id === f.layer.id && typeof o.start === "number" ? { start: o.start } : {}) }));
      const last = Math.max(...family.map(id => s.layers!.findIndex(l => l.id === id)));
      s.layers!.splice(last + 1, 0, ...copies);
      return `Duplicated ${o.id} as ${top}.`;
    }
    case "move": {
      const f = find(s, o.id);
      if (f.kind === "shot") {
        const to = Math.floor(num(o.index, "index")) - 1;
        if (to < 0 || to >= s.scenes.length) fail(`"index" goes from 1 to ${s.scenes.length}.`);
        const [scene] = s.scenes.splice(f.index, 1);
        s.scenes.splice(to, 0, scene);
        return `Moved ${o.id} to position ${to + 1}.`;
      }
      const start = r3(num(o.start, "start"));
      if (f.kind === "clip") f.clip.start = start; else f.layer.start = f.layer.parent ? start : start;
      return `Moved ${o.id} to ${start} s.`;
    }
    case "trim": {
      const f = find(s, o.id);
      if (f.kind === "shot") { s.scenes[f.index].seconds = r3(num(o.seconds, "seconds")); return `Shot ${f.index + 1} now lasts ${r3(o.seconds)} s.`; }
      if (f.kind === "clip") {
        const c = f.clip, rate = c.speed ?? 1, end = c.start + clipLength(c);
        if (typeof o.start === "number") { c.inPoint = r3(c.inPoint + (o.start - c.start) * rate); c.start = r3(o.start); }
        if (typeof o.end === "number") c.outPoint = r3(c.inPoint + (o.end - c.start) * rate);
        else if (typeof o.start === "number") c.outPoint = r3(c.inPoint + (end - c.start) * rate);
        if (c.inPoint < 0) fail("The clip cannot start before its file does.");
        return `Trimmed ${c.id} to ${r3(c.start)}–${r3(c.start + clipLength(c))} s.`;
      }
      const l = f.layer, abs = absoluteStart(s, l), end = abs + l.length;
      const newStart = typeof o.start === "number" ? o.start : abs, newEnd = typeof o.end === "number" ? o.end : end;
      if (newEnd - newStart < 0.04) fail("A layer lasts at least 0.04 s.");
      if (l.preset) return rebuild(s, l, { start: l.start + (newStart - abs), length: newEnd - newStart });
      const shift = newStart - abs;
      if (l.keys && shift) { l.keys = l.keys.map(k => ({ ...k, t: r3(k.t - shift) })).filter(k => k.t >= 0); if (!l.keys.length) delete l.keys; }
      l.start = r3(l.start + shift); l.length = r3(newEnd - newStart);
      if (l.keys) { l.keys = l.keys.filter(k => k.t <= l.length + 0.0005); if (!l.keys.length) delete l.keys; }
      return `Trimmed ${l.id} to ${r3(newStart)}–${r3(newEnd)} s.`;
    }
    case "split": return `Split ${o.id} at ${o.at} s; the second part is ${splitItem(s, find(s, o.id), num(o.at, "at"), newId)}.`;
    case "order": {
      const f = find(s, o.id);
      if (f.kind === "shot") fail(`To reorder shots use "move" with an index.`);
      const list = (f.kind === "clip" ? s.clips! : s.layers!) as { id: string; parent?: string }[];
      const item = f.kind === "clip" ? f.clip : f.layer, from = list.indexOf(item);
      const siblings = list.filter(x => (x as { parent?: string }).parent === (item as { parent?: string }).parent);
      const pos = siblings.indexOf(item), to = o.to === "front" ? siblings.length - 1 : o.to === "back" ? 0 : o.to === "forward" ? Math.min(siblings.length - 1, pos + 1)
        : o.to === "backward" ? Math.max(0, pos - 1) : fail(`"to" is front, back, forward or backward.`);
      if (f.kind === "layer") {
        // A layer moves with its whole family, and stays after its group.
        const family = layerFamily(s.layers!, f.layer.id), block = s.layers!.filter(l => family.has(l.id));
        const rest = s.layers!.filter(l => !family.has(l.id)), anchor = siblings[to];
        let at = rest.indexOf(anchor as StudioLayer);
        if (anchor === item) return `${o.id} is already there.`;
        if (to > pos) { const tail = layerFamily(s.layers!, anchor.id); at = Math.max(...rest.map((l, i) => tail.has(l.id) ? i : -1)) + 1; }
        rest.splice(at, 0, ...block);
        s.layers = rest;
      } else { list.splice(from, 1); list.splice(list.indexOf(siblings[to] as never) + (to > pos ? 1 : 0), 0, item); }
      return `Moved ${o.id} ${o.to}.`;
    }
    case "keyframe": addKey(s, find(s, o.id), o); return `Keyframe on ${o.id}: ${o.property} = ${JSON.stringify(o.value)} at ${o.at} s${o.ease ? " (" + o.ease + ")" : ""}.`;
    case "delete_keyframe": removeKey(s, find(s, o.id), o); return `Removed the keyframe of ${o.id} at ${o.at} s.`;
    case "move_keyframe": removeKey(s, find(s, o.id), o, num(o.to, "to")); return `Moved the keyframe of ${o.id} from ${o.at} s to ${o.to} s.`;
    case "preset": {
      const gid = typeof o.group_id === "string" && /^[\w-]{1,40}$/.test(o.group_id) ? o.group_id : newId();
      if (s.layers?.some(l => l.id === gid)) fail(`The id ${gid} is already used.`);
      const layers = presetLayers(s, o, gid);
      s.layers = [...(s.layers ?? []), ...layers];
      return `Placed preset ${o.preset} as group ${gid} at ${r3(layers[0].start)} s for ${layers[0].length} s.`;
    }
    case "preset_update": {
      const f = find(s, o.id);
      if (f.kind !== "layer" || !f.layer.preset) fail(`${o.id} is not a preset group (or it was broken apart).`);
      return rebuild(s, (f as { layer: StudioLayer }).layer, { length: o.length, place: o.place, values: o.values });
    }
    case "break_apart": {
      const f = find(s, o.id);
      if (f.kind !== "layer" || !f.layer.preset) fail(`${o.id} is not a preset group.`);
      delete (f as { layer: StudioLayer }).layer.preset;
      return `Broke ${o.id} apart: its layers can now be edited one by one.`;
    }
    case "effect_add": {
      const id = o.effect as StudioEffectId;
      if (!studioEffectIds.includes(id)) fail(`Unknown effect. Use one of: ${studioEffectIds.join(", ")}.`);
      const target = effectsOf(s, o.target);
      const fx: StudioEffect = { id, ...effectDefaults[id], ...(typeof o.amount === "number" ? { amount: o.amount } : {}),
        ...(o.color ? { color: o.color } : {}), ...(o.color2 ? { color2: o.color2 } : {}), ...(typeof o.speed === "number" ? { speed: o.speed } : {}),
        ...(id === "grade" && o.grade !== undefined ? { grade: mergeGrade(undefined, gradeOf(o.grade)) } : {}),
        seed: typeof o.seed === "number" ? Math.floor(o.seed) : Math.floor(Math.abs(Math.sin((target.list?.length ?? 0) + id.length * 97 + filmLength(s)) * 1e6)) };
      target.save([...(target.list ?? []), fx]);
      return `Added the ${id} effect to ${o.target}.`;
    }
    case "effect_set": case "effect_remove": {
      const target = effectsOf(s, o.target), index = Math.floor(num(o.index, "index"));
      const list = [...(target.list ?? [])];
      if (!list[index]) fail(`${o.target} has ${list.length} effect(s); "index" starts at 0.`);
      if (o.op === "effect_remove") list.splice(index, 1);
      else {
        for (const k of ["amount", "color", "color2", "speed", "seed"] as const) if (o[k] !== undefined) (list[index] as unknown as Record<string, unknown>)[k] = o[k];
        // Grade sliders are merged into the ones already set; a slider at 0 goes back to neutral.
        if (o.grade !== undefined) {
          if (list[index].id !== "grade") fail(`Effect ${index} is ${list[index].id}: "grade" sliders only exist on the grade effect.`);
          const merged = mergeGrade(list[index].grade, gradeOf(o.grade));
          list[index] = { ...list[index], grade: merged };
          if (!Object.keys(merged).length) delete list[index].grade;
        }
      }
      target.save(list);
      return o.op === "effect_remove" ? `Removed effect ${index} of ${o.target}.` : `Adjusted effect ${index} of ${o.target}.`;
    }
    case "batch": {
      const ids: string[] = Array.isArray(o.ids) ? o.ids : (s.layers ?? []).filter(l => (!o.kind || l.kind === o.kind) && (!o.match || (l.text ?? "").toLowerCase().includes(String(o.match).toLowerCase()))).map(l => l.id);
      if (!ids.length) fail("No item matches.");
      for (const id of ids) update(s, find(s, id), o.set);
      return `Changed ${ids.length} item(s): ${Object.keys(o.set ?? {}).join(", ")}.`;
    }
    case "captions": {
      if (!s.wordStyle) fail("The film has no word-by-word captions to restyle.");
      const allowed = new Set(["look", "perLine", "place", "ink", "accent", "upper", "emoji"]);
      for (const [k, v] of Object.entries(o.set ?? {})) {
        if (!allowed.has(k)) fail(`Captions have ${[...allowed].join(", ")}.`);
        (s.wordStyle as unknown as Record<string, unknown>)[k] = v;
      }
      return `Restyled the captions: ${Object.keys(o.set ?? {}).join(", ")}.`;
    }
    case "caption_set": {
      // Correct a classic subtitle cue: text and/or its times (seconds of the film). Cues stay ordered and inside the film.
      const i = Math.floor(num(o.index, "index")) - 1, cue = s.captions?.[i];
      if (!cue) fail(`The film has ${s.captions?.length ?? 0} subtitle cue(s); "index" goes from 1.`);
      const next = { ...cue, ...(typeof o.text === "string" ? { text: o.text } : {}), ...(o.start !== undefined ? { start: num(o.start, "start") } : {}), ...(o.end !== undefined ? { end: num(o.end, "end") } : {}) };
      if (!next.text.trim() || next.text.length > 180) fail("A subtitle has 1 to 180 characters.");
      s.captions = s.captions!.map((c, k) => k === i ? next : c);
      return `Corrected subtitle ${i + 1}.`;
    }
    case "captions_import": {
      // Replace the classic subtitles with the cues of an SRT or VTT text; they must be ordered, inside the film and at most 180 characters.
      const cues = parseSubtitles(typeof o.text === "string" ? o.text : fail(`"text" is the SRT or VTT content.`));
      if (cues.length > 240) fail("At most 240 subtitles.");
      let end = 0;
      for (const [k, c] of cues.entries()) {
        if (c.end <= c.start || c.start < end - 0.000001) fail(`Subtitle ${k + 1} must start after the previous one ends and last more than 0 s.`);
        if (c.text.length > 180) fail(`Subtitle ${k + 1} is longer than 180 characters.`);
        if (c.end > filmLength(s) + 0.000001) fail(`Subtitle ${k + 1} ends at ${c.end} s but the film lasts ${r3(filmLength(s))} s.`);
        end = c.end;
      }
      s.captions = cues;
      return `Imported ${cues.length} subtitle(s).`;
    }
    case "caption_delete": {
      const i = Math.floor(num(o.index, "index")) - 1;
      if (!s.captions?.[i]) fail(`The film has ${s.captions?.length ?? 0} subtitle cue(s); "index" goes from 1.`);
      s.captions = s.captions.filter((_, k) => k !== i);
      if (!s.captions.length) delete s.captions;
      return `Deleted subtitle ${i + 1}.`;
    }
    case "brand": {
      if (!Array.isArray(o.colors) || o.colors.length !== 3) fail(`"colors" is a list of three colours like #6c4cf5.`);
      s.brand = { colors: [o.colors[0], o.colors[1], o.colors[2]] };
      return "Changed the brand colours (every preset follows).";
    }
    case "film": {
      const set = o.set ?? {};
      for (const [k, v] of Object.entries(set)) {
        if (k === "title") s.title = String(v);
        else if (k === "look") { if (v === null || v === "neutral") delete s.look; else if ((studioLooks as readonly string[]).includes(String(v))) s.look = v as StudioStory["look"]; else fail(`Looks: ${studioLooks.join(", ")}.`); }
        else fail(`The film's settable properties are title and look (use effect_add with target "film" for the other looks).`);
      }
      return `Changed the film: ${Object.keys(set).join(", ")}.`;
    }
    case "platform": {
      // The export preset of a platform; it also sets the picture format, like the editor's panel. null or "none" clears it.
      if (o.platform === null || o.platform === "none") { delete s.platform; return "Removed the export preset (the picture format stays)."; }
      if (typeof o.platform !== "string" || !(studioPlatforms as readonly string[]).includes(o.platform))
        fail(`"platform" is one of ${studioPlatforms.join(", ")} (or null to clear it).`);
      const spec = platformSpecs[o.platform as StudioPlatform];
      s.platform = o.platform as StudioPlatform; s.aspect = spec.aspect;
      return `Export preset ${o.platform}: ${spec.width}x${spec.height}, ${spec.fps} fps, ${spec.loudness} LUFS${spec.maxSeconds ? `, usual limit ${spec.maxSeconds} s` : ""}.`;
    }
    default:
      return fail(`Unknown operation "${o.op}". Operations: platform, add_layer, add_clip, add_shot, update, delete, duplicate, move, trim, split, order, caption_set, caption_delete, keyframe, delete_keyframe, move_keyframe, preset, preset_update, break_apart, effect_add, effect_set, effect_remove, batch, captions, brand, film.`);
  }
}

/** The grade of an operation: known sliders from -1 to 1, curves, hsl, wheels, and a lut (null removes the lut). */
type GradePatch = Omit<StudioGrade, "lut"> & { lut?: StudioGrade["lut"] | null };
function gradeOf(input: unknown): GradePatch {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(`"grade" is an object of sliders (see the operation list).`);
  const { lut, ...rest } = input as Record<string, unknown>;
  if (lut === null) return { ...(gradeOf(rest) as Omit<StudioGrade, "lut">), lut: null };
  if (typeof lut === "object" && lut && "path" in lut) fail(`The LUT file "${String((lut as { path: unknown }).path)}" could not be read: video_studio_edit reads .cube files of the library (uploads/…) only.`);
  const g = lut === undefined ? rest : { ...rest, lut };
  if (!validGrade(g)) fail(`"grade" holds sliders from -1 to 1 among ${gradeKeys.join(", ")}, "curves" {master|r|g|b: 2–8 points [x,y] with x increasing}, "hsl" {${hueBands.join("|")}: {h,s,l}}, "wheels" {${wheelNames.join("|")}: {r,g,b,l}} and "lut" {path: a .cube file of the library, amount?} (lut: null removes it).`);
  return g;
}

/** A change of the grade merged into the grade already there: sliders one by one, each curve, band or wheel as a whole. */
function mergeGrade(old: StudioGrade | undefined, patch: GradePatch): StudioGrade {
  const { lut, curves, hsl, wheels, ...sliders } = patch;
  const merged: StudioGrade = { ...(old ?? {}), ...sliders };
  if (curves) merged.curves = { ...(old?.curves ?? {}), ...curves };
  if (hsl) merged.hsl = { ...(old?.hsl ?? {}), ...hsl };
  if (wheels) merged.wheels = { ...(old?.wheels ?? {}), ...wheels };
  if (lut === null) delete merged.lut; else if (lut) merged.lut = lut;
  return cleanGrade(merged);
}

/** Rebuilds a preset group with new inputs, length or place (the hold changes, not the entrance or exit). */
function rebuild(s: StudioStory, group: StudioLayer, change: { start?: number; length?: number; place?: string; values?: Record<string, unknown> }) {
  const placement = placementOf(group)!;
  const built = presetLayers(s, { op: "preset", preset: placement.id, start: change.start ?? group.start, length: change.length ?? group.length,
    place: change.place ?? placement.place, backdrop: placement.backdrop, values: { ...placement.values, ...(change.values ?? {}) } }, group.id);
  const family = layerFamily(s.layers!, group.id), at = s.layers!.findIndex(l => l.id === group.id);
  const rest = s.layers!.filter(l => !family.has(l.id));
  rest.splice(at, 0, ...built.map(l => group.parent && l.id === group.id ? { ...l, parent: group.parent } : l));
  s.layers = rest;
  return `Rebuilt preset ${group.id} (${built[0].length} s).`;
}

/** A short reading of the montage for the bot: tracks and items with their times and main properties. */
export function describeStory(s: StudioStory, version: number) {
  const total = filmLength(s);
  let at = 0;
  const shots = s.scenes.map((c, i) => { const start = at; at += c.seconds; return { id: "shot-" + (i + 1), start: r3(start), end: r3(at), text: c.text, media: c.media || undefined,
    transition: c.transition, camera: c.camera, textStyle: c.textStyle }; });
  return {
    version, title: s.title, format: s.aspect, platform: s.platform, fps: 30, seconds: r3(total), frames: Math.round(total * 30),
    limits: { maxSeconds: MAX_PROJECT_SECONDS, maxShots: 60, maxClips: 48, maxLayers: 240 },
    brand: s.brand?.colors, look: s.look, effects: s.effects, captions: s.wordStyle ? { words: s.words?.length ?? 0, style: s.wordStyle } : s.captions?.length ? { subtitles: s.captions.length } : undefined,
    shots,
    clips: (s.clips ?? []).map(c => ({ id: c.id, kind: c.kind, path: c.path, start: r3(c.start), end: r3(c.start + clipLength(c)), ...(c.speed ? { speed: c.speed } : {}),
      ...(c.kind === "visual" ? { x: c.x, y: c.y, scale: c.scale, opacity: c.opacity, shape: c.shape, blend: c.blend, flipX: c.flipX, flipY: c.flipY,
        rotation: c.rotation, crop: c.crop, chroma: c.chroma, keys: c.keys?.length, effects: c.effects?.map(e => e.id) } : { volume: c.volume, balance: c.balance, levels: c.levels }) })),
    layers: (s.layers ?? []).map(l => ({ id: l.id, kind: l.kind, parent: l.parent, start: r3(absoluteStart(s, l)), end: r3(absoluteStart(s, l) + l.length),
      ...(l.text ? { text: l.text } : {}), ...(l.preset ? { preset: l.preset.id } : {}), ...(l.shape ? { shape: l.shape } : {}), ...(l.bg ? { bg: l.bg } : {}),
      ...(l.keys ? { keys: l.keys.length } : {}), ...(l.effects ? { effects: l.effects.map(e => e.id) } : {}), ...(l.off ? { off: true } : {}) })),
    // F9 and F12: the cutaways (waiting or placed) and a reference video's pacing (numbers only: follow it when editing).
    ...(s.cutaways?.length ? { cutaways: s.cutaways.map(c => ({ at: c.at, seconds: c.seconds, visual: c.visual, placed: !!c.clip })) } : {}),
    ...(s.pace ? { pace: s.pace } : {}),
  };
}
