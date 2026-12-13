// Native SKLUBS graphic document, schema v1. Pure functions, no DOM: usable by the editor and by bots.
export const DOC_SCHEMA = "sklubs.graphic.v1";
export type LayerType = "text" | "rect" | "ellipse" | "image";
export interface Layer {
  id: string; type: LayerType; name: string;
  x: number; y: number; width: number; height: number; rotation: number; opacity: number;
  visible: boolean; locked: boolean;
  fill?: string; text?: string; fontSize?: number; src?: string;
  provenance?: { source: "manual" | "bot" | "ai" | "import"; note?: string };
}
export interface GraphicDoc { schema: typeof DOC_SCHEMA; revision: number; width: number; height: number; background: string; layers: Layer[] }
export const MAX_LAYERS = 500, MAX_PIXELS = 16_000_000, MAX_SIDE = 8000, MAX_JSON = 8_000_000;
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
  if (l.type === "text" && (typeof l.text !== "string" || l.text.length > 5000 || !num(l.fontSize, 4, 1000))) throw Error("Invalid text layer");
  if (l.type === "image" && !safeSrc(l.src)) throw Error("Invalid image source");
}
export function assertDoc(d: GraphicDoc): void {
  if (!d || d.schema !== DOC_SCHEMA) throw Error("Unsupported document schema");
  if (!Number.isInteger(d.revision) || d.revision < 0) throw Error("Invalid revision");
  if (!num(d.width, 1, MAX_SIDE) || !num(d.height, 1, MAX_SIDE) || d.width * d.height > MAX_PIXELS) throw Error("Invalid page size");
  if (!color(d.background)) throw Error("Invalid background");
  if (!Array.isArray(d.layers) || d.layers.length > MAX_LAYERS) throw Error("Too many layers");
  const ids = new Set<string>();
  for (const l of d.layers) { assertLayer(l); if (ids.has(l.id)) throw Error("Duplicate layer id"); ids.add(l.id); }
}
export function parseDoc(json: string): GraphicDoc {
  if (typeof json !== "string" || json.length > MAX_JSON) throw Error("Document too large");
  const d = JSON.parse(json) as GraphicDoc; assertDoc(d); return d;
}
export const serializeDoc = (d: GraphicDoc) => { assertDoc(d); return JSON.stringify(d); };

// Commands: immutable, validated, bump revision. `base` = optimistic version check for bots/concurrent editors.
export type Cmd =
  | { op: "add"; layer: Layer }
  | { op: "update"; id: string; patch: Partial<Omit<Layer, "id" | "type">> }
  | { op: "remove"; id: string }
  | { op: "move"; id: string; to: number }
  | { op: "page"; width?: number; height?: number; background?: string };
export function apply(d: GraphicDoc, cmd: Cmd, base?: number): GraphicDoc {
  if (base !== undefined && base !== d.revision) throw Error(`Revision conflict: document is at ${d.revision}`);
  const find = (id: string) => { const i = d.layers.findIndex((l) => l.id === id); if (i < 0) throw Error("Unknown layer"); return i; };
  let layers = d.layers, next: GraphicDoc = d;
  if (cmd.op === "add") layers = [...layers, cmd.layer];
  else if (cmd.op === "update") { const i = find(cmd.id); layers = layers.map((l, k) => (k === i ? { ...l, ...cmd.patch } as Layer : l)); }
  else if (cmd.op === "remove") { const i = find(cmd.id); layers = layers.filter((_, k) => k !== i); }
  else if (cmd.op === "move") { const i = find(cmd.id); const to = Math.max(0, Math.min(layers.length - 1, cmd.to)); const c = [...layers]; const [x] = c.splice(i, 1); c.splice(to, 0, x); layers = c; }
  else next = { ...d, width: cmd.width ?? d.width, height: cmd.height ?? d.height, background: cmd.background ?? d.background };
  next = { ...next, layers, revision: d.revision + 1 };
  assertDoc(next); return next;
}

// Single-step undo/redo: one history entry per command (or per grouped batch).
export interface History { past: GraphicDoc[]; present: GraphicDoc; future: GraphicDoc[] }
export const history = (d: GraphicDoc): History => ({ past: [], present: d, future: [] });
export function commit(h: History, d: GraphicDoc): History { return { past: [...h.past, h.present].slice(-100), present: d, future: [] }; }
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;
