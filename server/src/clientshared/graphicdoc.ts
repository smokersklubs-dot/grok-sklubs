import { assertTextTypography, resizeTextTypography, type TextTypography } from "./graphictypography.ts";
export * from "./graphictypography.ts";
// Native SKLUBS graphic document, schema v1. Pure functions, no DOM: usable by the editor and by bots.
export const DOC_SCHEMA = "sklubs.graphic.v1";
export type LayerType = "text" | "rect" | "ellipse" | "image";
/** Fonts a design may use: web-safe stacks only (nothing is downloaded, nothing can be tracked). The brand kit picks among these. */
export const FONTS = ["Inter", "Georgia", "Palatino", "Courier New", "Trebuchet MS", "Verdana", "Impact", "Comic Sans MS"] as const;
export type FontName = (typeof FONTS)[number];
export const ANIM_KINDS = ["fade", "slide-up", "slide-left", "zoom", "pop"] as const;
export type AnimKind = (typeof ANIM_KINDS)[number];
/** Percentage margins from the uncropped source; never changes the source bytes. */
export interface ImageCrop { left: number; top: number; right: number; bottom: number }
export const FULL_IMAGE_CROP: Readonly<ImageCrop> = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });
export function assertImageCrop(c: ImageCrop): void {
  if (!c || typeof c !== "object" || Object.keys(c).length !== 4 ||
      ![c.left,c.top,c.right,c.bottom].every(v => Number.isInteger(v) && v >= 0 && v < 100) ||
      c.left + c.right >= 100 || c.top + c.bottom >= 100) throw Error("Invalid image crop");
}
export function cropPixels(c: ImageCrop | undefined, width: number, height: number) {
  const crop = c ?? FULL_IMAGE_CROP; assertImageCrop(crop);
  return { x: width * crop.left / 100, y: height * crop.top / 100,
    width: width * (100 - crop.left - crop.right) / 100, height: height * (100 - crop.top - crop.bottom) / 100 };
}
export const BLEND_MODES = ["source-over", "multiply", "screen", "overlay", "darken", "lighten"] as const;
export type BlendMode = (typeof BLEND_MODES)[number];
export interface LinearGradient { angle: number; stops: { offset: number; color: string }[] }
export const validGroupId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);
export function assertGradient(g: LinearGradient): void {
  if (!g || typeof g !== "object" || Object.keys(g).length !== 2 ||
      !num(g.angle,-360,360) || !Array.isArray(g.stops) || g.stops.length < 2 || g.stops.length > 8)
    throw Error("Invalid linear gradient");
  let previous = -1;
  for (const stop of g.stops) {
    if (!stop || typeof stop !== "object" || Object.keys(stop).length !== 2 ||
        !num(stop.offset,0,1) || stop.offset <= previous || typeof stop.color !== "string" ||
        !/^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|var\(--[a-z0-9-]+\))$/i.test(stop.color))
      throw Error("Invalid gradient stop");
    previous = stop.offset;
  }
  if (g.stops[0].offset !== 0 || g.stops[g.stops.length-1].offset !== 1) throw Error("Gradient must span 0 to 1");
}
export interface Layer {
  id: string; type: LayerType; name: string;
  /** A flat, page-local selection group; no reparenting, geometry or z-order changes. */
  groupId?: string;
  /** Optional advanced typography; absent on legacy designs and prohibited on non-text layers. */
  typography?: TextTypography;
  /** Optional linear colour fill on a shape. Existing solid fill remains the fallback. */
  gradient?: LinearGradient;
  blendMode?: BlendMode;
  x: number; y: number; width: number; height: number; rotation: number; opacity: number;
  visible: boolean; locked: boolean;
  fill?: string; text?: string; fontSize?: number; src?: string;
  crop?: ImageCrop;
  /** Optional independent alpha matte; only embedded PNG/WebP, never a remote URL. */
  mask?: string;
  /** Text: one of FONTS (default Inter). */
  fontFamily?: FontName;
  /** Effects: a drop shadow and/or a blur, applied when the page is drawn and exported. */
  shadow?: { x: number; y: number; blur: number; color: string };
  blur?: number;
  /** Entrance animation, played in the preview and in the video export. */
  anim?: { kind: AnimKind; ms: number; delay: number };
  provenance?: { source: "manual" | "bot" | "ai" | "import"; note?: string };
}
/** An extra page of a design. Page 1 is the document itself (width/height/background/layers), so older designs keep working. */
export interface Page { id: string; name: string; width: number; height: number; background: string; layers: Layer[] }
export interface GraphicDoc {
  schema: typeof DOC_SCHEMA; revision: number; width: number; height: number; background: string; layers: Layer[];
  /** Name of page 1. */
  pageName?: string;
  /** Pages 2..n (absent for a single-page design). */
  pages?: Page[];
}
export const MAX_LAYERS = 500, MAX_PIXELS = 16_000_000, MAX_SIDE = 8000, MAX_JSON = 8_000_000, MAX_PAGES = 30;
const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const color = (v: unknown) => typeof v === "string" && /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))$/i.test(v);
// Images: only embedded raster data. No remote URL (SSRF/tracking), no SVG (script risk).
const safeSrc = (v: unknown) => typeof v === "string" && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(v) && v.length < 6_000_000;

export function createDoc(width = 1080, height = 1080, background = "#ffffff"): GraphicDoc {
  const d: GraphicDoc = { schema: DOC_SCHEMA, revision: 0, width, height, background, layers: [] };
  assertDoc(d); return d;
}
export function assertLayer(l: Layer): void {
  if (!l || typeof l.id !== "string" || !/^[\w-]{1,64}$/.test(l.id)) throw Error("Invalid layer id");
  if (!["text", "rect", "ellipse", "image"].includes(l.type)) throw Error("Invalid layer type");
  if (typeof l.name !== "string" || l.name.length > 120) throw Error("Invalid layer name");
  if (!num(l.x, -1e5, 1e5) || !num(l.y, -1e5, 1e5) || !num(l.width, 1, MAX_SIDE) || !num(l.height, 1, MAX_SIDE)) throw Error("Invalid layer bounds");
  if (!num(l.rotation, -360, 360) || !num(l.opacity, 0, 1)) throw Error("Invalid layer transform");
  if (typeof l.visible !== "boolean" || typeof l.locked !== "boolean") throw Error("Invalid layer flags");
  if (l.fill !== undefined && !color(l.fill)) throw Error("Invalid fill");
  if (l.groupId !== undefined && !validGroupId(l.groupId)) throw Error("Invalid group id");
  if (l.gradient !== undefined) {
    if (l.type !== "rect" && l.type !== "ellipse") throw Error("Gradient requires a shape");
    assertGradient(l.gradient);
  }
  if (l.blendMode !== undefined && !(BLEND_MODES as readonly string[]).includes(l.blendMode)) throw Error("Invalid blend mode");
  if (l.type === "text" && (typeof l.text !== "string" || l.text.length > 5000 || !num(l.fontSize, 4, 1000))) throw Error("Invalid text layer");
  if (l.type === "image" && !safeSrc(l.src)) throw Error("Invalid image source");
  if (l.crop !== undefined) { if (l.type !== "image") throw Error("Invalid image crop"); assertImageCrop(l.crop); }
  if (l.mask !== undefined && (l.type!=="image" || !safeSrc(l.mask) || !/^data:image\/(png|webp);/i.test(l.mask))) throw Error("Invalid image mask");
  if (l.fontFamily !== undefined && !(FONTS as readonly string[]).includes(l.fontFamily)) throw Error("Invalid font");
  if (l.typography !== undefined) { if (l.type !== "text") throw Error("Invalid text typography"); assertTextTypography(l.typography); }
  if (l.shadow !== undefined && !(l.shadow && num(l.shadow.x, -500, 500) && num(l.shadow.y, -500, 500) && num(l.shadow.blur, 0, 200) && color(l.shadow.color))) throw Error("Invalid effect");
  if (l.blur !== undefined && !num(l.blur, 0, 100)) throw Error("Invalid effect");
  if (l.anim !== undefined && !(l.anim && (ANIM_KINDS as readonly string[]).includes(l.anim.kind) && num(l.anim.ms, 100, 5000) && num(l.anim.delay, 0, 10000))) throw Error("Invalid animation");
}
function assertPageBody(p: { width: number; height: number; background: string; layers: Layer[] }): void {
  if (!num(p.width, 1, MAX_SIDE) || !num(p.height, 1, MAX_SIDE) || p.width * p.height > MAX_PIXELS) throw Error("Invalid page size");
  if (!color(p.background)) throw Error("Invalid background");
  if (!Array.isArray(p.layers) || p.layers.length > MAX_LAYERS) throw Error("Too many layers");
  const ids = new Set<string>();
  for (const l of p.layers) { assertLayer(l); if (ids.has(l.id)) throw Error("Duplicate layer id"); ids.add(l.id); }
}
const pname = (v: unknown) => typeof v === "string" && v.length <= 80;
export function assertDoc(d: GraphicDoc): void {
  if (!d || d.schema !== DOC_SCHEMA) throw Error("Unsupported document schema");
  if (!Number.isInteger(d.revision) || d.revision < 0) throw Error("Invalid revision");
  assertPageBody(d);
  if (d.pageName !== undefined && !pname(d.pageName)) throw Error("Invalid page name");
  if (d.pages !== undefined) {
    if (!Array.isArray(d.pages) || d.pages.length > MAX_PAGES - 1) throw Error("Too many pages");
    const ids = new Set<string>();
    for (const p of d.pages) {
      if (!p || typeof p.id !== "string" || !/^[\w-]{1,64}$/.test(p.id) || ids.has(p.id)) throw Error("Invalid page id");
      ids.add(p.id);
      if (!pname(p.name)) throw Error("Invalid page name");
      assertPageBody(p);
    }
  }
}
/** Pages, always 1..n. Page 1 is the document itself. */
export const pageCount = (d: GraphicDoc) => 1 + (d.pages?.length ?? 0);
export function getPage(d: GraphicDoc, i = 0): Page {
  if (!Number.isInteger(i) || i < 0 || i >= pageCount(d)) throw Error("Unknown page");
  return i === 0 ? { id: "p1", name: d.pageName ?? "", width: d.width, height: d.height, background: d.background, layers: d.layers } : d.pages![i - 1];
}
export function setPage(d: GraphicDoc, i: number, p: Page): GraphicDoc {
  if (i === 0) { const { pageName: _n, ...rest } = d; return { ...rest, ...(p.name ? { pageName: p.name } : {}), width: p.width, height: p.height, background: p.background, layers: p.layers }; }
  return { ...d, pages: d.pages!.map((q, k) => (k === i - 1 ? p : q)) };
}
export function parseDoc(json: string): GraphicDoc {
  if (typeof json !== "string" || json.length > MAX_JSON) throw Error("Document too large");
  const d = JSON.parse(json) as GraphicDoc; assertDoc(d); return d;
}
export const serializeDoc = (d: GraphicDoc) => { assertDoc(d); return JSON.stringify(d); };

// Commands: immutable, validated, bump revision. `base` = optimistic version check for bots/concurrent editors.
export type Cmd =
  | { op: "add"; layer: Layer; page?: number }
  | { op: "update"; id: string; patch: Partial<Omit<Layer, "id" | "type" | "crop" | "groupId">>; page?: number }
  | { op: "cropImage"; id: string; crop: ImageCrop; page?: number }
  | { op: "remove"; id: string; page?: number }
  | { op: "move"; id: string; to: number; page?: number }
  | { op: "page"; width?: number; height?: number; background?: string; page?: number }
  /** Change the page size AND adapt the layout: "fit" scales everything by one factor and centres it, "stretch" scales each axis on its own. */
  | { op: "resize"; width: number; height: number; mode?: ResizeMode; page?: number }
  | { op: "addPage"; id?: string; name?: string; width?: number; height?: number; background?: string; copyOf?: number }
  | { op: "removePage"; page: number }
  | { op: "movePage"; page: number; to: number }
  | { op: "renamePage"; page: number; name: string };
export type ResizeMode = "fit" | "stretch";
const round = (n: number) => Math.round(n * 100) / 100;
/** Layout adaptation to a new page size. Pure: text size, shadows and blurs follow the scale; every layer stays inside the page. */
export function resizeLayers(layers: Layer[], from: { width: number; height: number }, to: { width: number; height: number }, mode: ResizeMode = "fit"): Layer[] {
  const sx = to.width / from.width, sy = to.height / from.height;
  const s = Math.min(sx, sy), fx = mode === "fit" ? s : sx, fy = mode === "fit" ? s : sy;
  const ox = mode === "fit" ? (to.width - from.width * s) / 2 : 0, oy = mode === "fit" ? (to.height - from.height * s) / 2 : 0;
  return layers.map((l) => {
    const r: Layer = { ...l, x: round(ox + l.x * fx), y: round(oy + l.y * fy), width: Math.max(1, round(l.width * fx)), height: Math.max(1, round(l.height * fy)) };
    if (l.fontSize !== undefined) r.fontSize = Math.max(4, Math.min(1000, round(l.fontSize * s)));
    if (l.typography !== undefined) r.typography = resizeTextTypography(l.typography, s);
    if (l.shadow) r.shadow = { ...l.shadow, x: round(l.shadow.x * s), y: round(l.shadow.y * s), blur: Math.min(200, round(l.shadow.blur * s)) };
    if (l.blur !== undefined) r.blur = Math.min(100, round(l.blur * s));
    return r;
  });
}
const newPageId = (d: GraphicDoc) => { let n = pageCount(d) + 1; const used = new Set((d.pages ?? []).map((p) => p.id)); while (used.has("p" + n)) n++; return "p" + n; };
export function apply(d: GraphicDoc, cmd: Cmd, base?: number): GraphicDoc {
  if (base !== undefined && base !== d.revision) throw Error(`Revision conflict: document is at ${d.revision}`);
  let next: GraphicDoc = d;
  if (cmd.op === "addPage") {
    if (pageCount(d) >= MAX_PAGES) throw Error("Too many pages");
    const src = getPage(d, cmd.copyOf ?? 0);
    const pg: Page = cmd.copyOf !== undefined
      ? { ...src, id: cmd.id ?? newPageId(d), name: cmd.name ?? src.name }
      : { id: cmd.id ?? newPageId(d), name: cmd.name ?? "", width: cmd.width ?? src.width, height: cmd.height ?? src.height, background: cmd.background ?? src.background, layers: [] };
    next = { ...d, pages: [...(d.pages ?? []), pg] };
  } else if (cmd.op === "removePage") {
    if (pageCount(d) < 2) throw Error("A design keeps at least one page");
    getPage(d, cmd.page);
    const all = Array.from({ length: pageCount(d) }, (_, i) => getPage(d, i)).filter((_, i) => i !== cmd.page);
    const [first, ...rest] = all; const { pages: _p, pageName: _n, ...core } = d;
    next = { ...core, ...(first.name ? { pageName: first.name } : {}), width: first.width, height: first.height, background: first.background, layers: first.layers, ...(rest.length ? { pages: rest } : {}) };
  } else if (cmd.op === "movePage") {
    getPage(d, cmd.page);
    const all = Array.from({ length: pageCount(d) }, (_, i) => getPage(d, i)); const to = Math.max(0, Math.min(all.length - 1, cmd.to));
    const [x] = all.splice(cmd.page, 1); all.splice(to, 0, x);
    const [first, ...rest] = all; const { pages: _p, pageName: _n, ...core } = d;
    next = { ...core, ...(first.name ? { pageName: first.name } : {}), width: first.width, height: first.height, background: first.background, layers: first.layers, ...(rest.length ? { pages: rest } : {}) };
  } else if (cmd.op === "renamePage") {
    const p = getPage(d, cmd.page); next = setPage(d, cmd.page, { ...p, name: cmd.name });
  } else {
    const pi = cmd.page ?? 0, pg = getPage(d, pi);
    const find = (id: string) => { const i = pg.layers.findIndex((l) => l.id === id); if (i < 0) throw Error("Unknown layer"); return i; };
    let layers = pg.layers, np: Page = pg;
    if (cmd.op === "add") {
      if (cmd.layer.groupId !== undefined) throw Error("Use the group composition operation");
      layers = [...layers, cmd.layer];
    }
    else if (cmd.op === "update") { if ("crop" in cmd.patch) throw Error("Use cropImage to change the image crop"); if ("groupId" in cmd.patch) throw Error("Use the group composition operation"); const i = find(cmd.id); layers = layers.map((l, k) => (k === i ? { ...l, ...cmd.patch } as Layer : l)); }
    else if (cmd.op === "cropImage") {
      const i = find(cmd.id), l = layers[i];
      if (l.type !== "image") throw Error("Crop requires an image layer");
      if (l.locked) throw Error("Image layer is locked");
      assertImageCrop(cmd.crop);
      // Keep the remaining pixels at the same scale and position, even on a rotated layer.
      const prev = l.crop ?? FULL_IMAGE_CROP, nextCrop = { ...cmd.crop };
      const sx = l.width / (100 - prev.left - prev.right), sy = l.height / (100 - prev.top - prev.bottom);
      const dx = (nextCrop.left - prev.left) * sx, dy = (nextCrop.top - prev.top) * sy;
      const a = l.rotation * Math.PI / 180;
      layers = layers.map((v,k) => k === i ? { ...v, crop: nextCrop,
        x: round(l.x + dx * Math.cos(a) - dy * Math.sin(a)), y: round(l.y + dx * Math.sin(a) + dy * Math.cos(a)),
        width: round((100 - nextCrop.left - nextCrop.right) * sx),
        height: round((100 - nextCrop.top - nextCrop.bottom) * sy) } : v);
    }
    else if (cmd.op === "remove") { const i = find(cmd.id); layers = layers.filter((_, k) => k !== i); }
    else if (cmd.op === "move") { const i = find(cmd.id); const to = Math.max(0, Math.min(layers.length - 1, cmd.to)); const c = [...layers]; const [x] = c.splice(i, 1); c.splice(to, 0, x); layers = c; }
    else if (cmd.op === "resize") { if (!num(cmd.width, 1, MAX_SIDE) || !num(cmd.height, 1, MAX_SIDE)) throw Error("Invalid page size"); layers = resizeLayers(layers, pg, cmd, cmd.mode); np = { ...pg, width: cmd.width, height: cmd.height }; }
    else if (cmd.op === "page") np = { ...pg, width: cmd.width ?? pg.width, height: cmd.height ?? pg.height, background: cmd.background ?? pg.background };
    else throw Error("Unknown command");
    next = setPage(d, pi, { ...np, layers });
  }
  next = { ...next, revision: d.revision + 1 };
  assertDoc(next); return next;
}

// Single-step undo/redo: one history entry per command (or per grouped batch).
export interface History { past: GraphicDoc[]; present: GraphicDoc; future: GraphicDoc[] }
export const history = (d: GraphicDoc): History => ({ past: [], present: d, future: [] });
export function commit(h: History, d: GraphicDoc): History { return { past: [...h.past, h.present].slice(-100), present: d, future: [] }; }
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

// ---- Entrance animation: a pure function of time, so the preview, the video export and the tests all agree. ----
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const easeBack = (p: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2; };
/** How a layer is drawn `t` ms after the start: opacity factor, offset in page pixels and scale around its centre. No animation = always fully shown. */
export function animFrame(a: Layer["anim"], t: number): { o: number; dx: number; dy: number; s: number } {
  if (!a) return { o: 1, dx: 0, dy: 0, s: 1 };
  const p = clamp01((t - a.delay) / a.ms), e = easeOut(p);
  if (a.kind === "fade") return { o: e, dx: 0, dy: 0, s: 1 };
  if (a.kind === "slide-up") return { o: e, dx: 0, dy: (1 - e) * 80, s: 1 };
  if (a.kind === "slide-left") return { o: e, dx: (1 - e) * 120, dy: 0, s: 1 };
  if (a.kind === "zoom") return { o: e, dx: 0, dy: 0, s: 0.6 + 0.4 * e };
  return { o: clamp01(p * 3), dx: 0, dy: 0, s: 0.3 + 0.7 * easeBack(p) };
}
/** Length of a page's animation in ms (0 when nothing moves). */
export const animLength = (layers: Layer[]) => layers.reduce((m, l) => (l.anim && l.visible ? Math.max(m, l.anim.delay + l.anim.ms) : m), 0);
