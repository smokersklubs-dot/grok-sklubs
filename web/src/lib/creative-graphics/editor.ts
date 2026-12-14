import { snapGraphic, type Bounds } from "./snap.ts";

/**
 * Canvix editor document (REA-CG15/19): a generated image stays immutable; the design on top of it is a
 * typed, editable document — text layers with stable ids, page-space bounds, a revision counter and
 * retouch values (REA-CG08 retouch: brightness/contrast/saturation, preview/export parity).
 * Pure model: no DOM, no React. The component renders it on a canvas; this file validates, moves
 * (with CG01 snapping) and serializes it. Serialization uses a fixed key order so a saved project
 * (JSON) roundtrips byte-stable and can be re-imported.
 */
export interface TextLayer {
  id: string;
  kind: "text";
  text: string;
  /** Top-left of the layer, page space. */
  x: number;
  y: number;
  fontSize: number;
  color: string;
}
export interface Retouch {
  brightness: number;
  contrast: number;
  saturation: number;
}
export interface EditorDoc {
  v: 1;
  rev: number;
  width: number;
  height: number;
  retouch: Retouch;
  layers: TextLayer[];
}
export interface GuideLine {
  axis: "x" | "y";
  position: number;
}

const MAX_DIM = 20_000;
const MAX_LAYERS = 200;
const MAX_TEXT = 500;
const finite = (n: number): boolean => Number.isFinite(n) && Math.abs(n) <= 1e7;
const clampRetouch = (n: number): number => Math.round(Math.max(-100, Math.min(100, finite(n) ? n : 0)));
const COLOR = /^#[0-9a-fA-F]{3,8}$/;
let counter = 0;
const newId = (): string => `t${Date.now().toString(36)}${(counter = (counter + 1) % 1e6).toString(36)}`;

function checkDim(w: number, h: number): void {
  if (!finite(w) || !finite(h) || w <= 0 || h <= 0 || w > MAX_DIM || h > MAX_DIM) throw new Error("Invalid Canvix page size");
}

export function createDoc(width: number, height: number): EditorDoc {
  checkDim(width, height);
  return { v: 1, rev: 0, width, height, retouch: { brightness: 0, contrast: 0, saturation: 0 }, layers: [] };
}

/** Approximate painted bounds of a text layer (the renderer measures exactly; snapping needs stable boxes). */
export function layerBounds(l: TextLayer): Bounds {
  return { x: l.x, y: l.y, width: Math.max(1, l.text.length) * l.fontSize * 0.6, height: l.fontSize * 1.2 };
}

export function addTextLayer(
  doc: EditorDoc,
  text: string,
  opts: { x?: number; y?: number; fontSize?: number; color?: string } = {},
): EditorDoc {
  if (doc.layers.length >= MAX_LAYERS) throw new Error("Canvix layer limit reached");
  const fontSize = Math.round(Math.max(6, Math.min(400, opts.fontSize != null && finite(opts.fontSize) ? opts.fontSize : 32)));
  const layer: TextLayer = {
    id: newId(),
    kind: "text",
    text: text.trim().slice(0, MAX_TEXT) || "Text",
    x: 0,
    y: 0,
    fontSize,
    color: opts.color && COLOR.test(opts.color) ? opts.color : "#ffffff",
  };
  const b = layerBounds(layer);
  layer.x = opts.x != null && finite(opts.x) ? opts.x : Math.max(0, (doc.width - b.width) / 2);
  layer.y = opts.y != null && finite(opts.y) ? opts.y : Math.max(0, (doc.height - b.height) / 2);
  return { ...doc, rev: doc.rev + 1, layers: [...doc.layers, layer] };
}

/** Move a layer, snapping its edges/centers to the page and the other layers (CG01). Off-page is refused by the snapper's bounds check. */
export function moveLayer(
  doc: EditorDoc,
  id: string,
  x: number,
  y: number,
  snap = true,
): { doc: EditorDoc; guides: GuideLine[] } {
  const target = doc.layers.find((l) => l.id === id);
  if (!target || !finite(x) || !finite(y)) return { doc, guides: [] };
  const others = doc.layers.filter((l) => l.id !== id).map(layerBounds);
  let r: { dx: number; dy: number; guides: GuideLine[] };
  try {
    r = snapGraphic({ ...layerBounds(target), x, y }, others, { width: doc.width, height: doc.height }, snap);
  } catch {
    return { doc, guides: [] };
  }
  const layers = doc.layers.map((l) => (l.id === id ? { ...l, x: x + r.dx, y: y + r.dy } : l));
  return { doc: { ...doc, rev: doc.rev + 1, layers }, guides: r.guides };
}

export function updateLayer(
  doc: EditorDoc,
  id: string,
  patch: Partial<Pick<TextLayer, "text" | "fontSize" | "color">>,
): EditorDoc {
  const layers = doc.layers.map((l) => {
    if (l.id !== id) return l;
    const next = { ...l };
    if (typeof patch.text === "string") next.text = patch.text.slice(0, MAX_TEXT);
    if (patch.fontSize != null && finite(patch.fontSize)) next.fontSize = Math.round(Math.max(6, Math.min(400, patch.fontSize)));
    if (typeof patch.color === "string" && COLOR.test(patch.color)) next.color = patch.color;
    return next;
  });
  return { ...doc, rev: doc.rev + 1, layers };
}

export function removeLayer(doc: EditorDoc, id: string): EditorDoc {
  return { ...doc, rev: doc.rev + 1, layers: doc.layers.filter((l) => l.id !== id) };
}

export function setRetouch(doc: EditorDoc, patch: Partial<Retouch>): EditorDoc {
  const r = { ...doc.retouch };
  if (patch.brightness != null) r.brightness = clampRetouch(patch.brightness);
  if (patch.contrast != null) r.contrast = clampRetouch(patch.contrast);
  if (patch.saturation != null) r.saturation = clampRetouch(patch.saturation);
  return { ...doc, rev: doc.rev + 1, retouch: r };
}

/** Deterministic JSON (fixed key order): the saved Canvix project, re-importable as-is. */
export function serializeDoc(doc: EditorDoc): string {
  return JSON.stringify({
    v: 1,
    rev: doc.rev,
    width: doc.width,
    height: doc.height,
    retouch: { brightness: doc.retouch.brightness, contrast: doc.retouch.contrast, saturation: doc.retouch.saturation },
    layers: doc.layers.map((l) => ({ id: l.id, kind: "text", text: l.text, x: l.x, y: l.y, fontSize: l.fontSize, color: l.color })),
  });
}

/** Validate an imported project; anything malformed is refused rather than repaired silently. */
export function parseDoc(json: string): EditorDoc {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error("Invalid Canvix document");
  }
  const d = o as Record<string, unknown>;
  if (!d || typeof d !== "object" || d.v !== 1) throw new Error("Invalid Canvix document");
  const width = Number(d.width);
  const height = Number(d.height);
  checkDim(width, height);
  const rev = Number.isFinite(Number(d.rev)) ? Math.max(0, Math.floor(Number(d.rev))) : 0;
  const rt = (d.retouch ?? {}) as Record<string, unknown>;
  const retouch: Retouch = {
    brightness: clampRetouch(Number(rt.brightness) || 0),
    contrast: clampRetouch(Number(rt.contrast) || 0),
    saturation: clampRetouch(Number(rt.saturation) || 0),
  };
  if (!Array.isArray(d.layers) || d.layers.length > MAX_LAYERS) throw new Error("Invalid Canvix document");
  const layers: TextLayer[] = d.layers.map((raw) => {
    const l = raw as Record<string, unknown>;
    if (!l || typeof l !== "object" || l.kind !== "text" || typeof l.id !== "string" || !l.id || typeof l.text !== "string") {
      throw new Error("Invalid Canvix document");
    }
    const x = Number(l.x);
    const y = Number(l.y);
    const fontSize = Number(l.fontSize);
    if (!finite(x) || !finite(y) || !finite(fontSize) || fontSize < 6 || fontSize > 400) throw new Error("Invalid Canvix document");
    return {
      id: l.id.slice(0, 64),
      kind: "text" as const,
      text: l.text.slice(0, MAX_TEXT),
      x,
      y,
      fontSize: Math.round(fontSize),
      color: typeof l.color === "string" && COLOR.test(l.color) ? l.color : "#ffffff",
    };
  });
  return { v: 1, rev, width, height, retouch, layers };
}
