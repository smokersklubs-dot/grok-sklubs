// Built-in templates of the Design Studio: ready-made first pages in the SKLUBS palette. Pure data + one builder, so they
// are the same for the editor, the preview cards and the tests. Texts are i18n keys, resolved when a design is created.
import { assertDoc, createDoc, type GraphicDoc, type Layer } from "./document.ts";

type Shape = { type: "rect" | "ellipse"; x: number; y: number; w: number; h: number; fill: string; opacity?: number };
type Txt = { type: "text"; x: number; y: number; w: number; h: number; size: number; fill: string; key: string; font?: "Georgia" | "Impact" | "Inter" };
export interface Template { id: string; width: number; height: number; background: string; layers: (Shape | Txt)[] }
const NUIT = "var(--bot-bleu-nuit)", PERLE = "var(--bot-blanc-perle)", VIOLET = "var(--bot-violet)", ROSE = "var(--bot-rose)", SOLEIL = "var(--bot-jaune-soleil)", TURQ = "var(--bot-turquoise)", EME = "var(--bot-emeraude)", ORANGE = "var(--bot-orange)";

export const TEMPLATES: Template[] = [
  { id: "promo", width: 1080, height: 1080, background: PERLE, layers: [
    { type: "ellipse", x: 620, y: -160, w: 700, h: 700, fill: ROSE, opacity: 0.9 }, { type: "rect", x: 0, y: 860, w: 1080, h: 220, fill: NUIT },
    { type: "text", x: 80, y: 300, w: 760, h: 300, size: 120, fill: NUIT, key: "cvx.tpl.promo.title", font: "Impact" },
    { type: "text", x: 80, y: 640, w: 760, h: 100, size: 48, fill: NUIT, key: "cvx.tpl.promo.sub" },
    { type: "text", x: 80, y: 920, w: 920, h: 90, size: 52, fill: PERLE, key: "cvx.tpl.promo.cta" } ] },
  { id: "story", width: 1080, height: 1920, background: NUIT, layers: [
    { type: "ellipse", x: -240, y: 1180, w: 900, h: 900, fill: VIOLET, opacity: 0.85 }, { type: "ellipse", x: 560, y: 120, w: 520, h: 520, fill: TURQ, opacity: 0.8 },
    { type: "text", x: 90, y: 760, w: 900, h: 320, size: 140, fill: PERLE, key: "cvx.tpl.story.title", font: "Impact" },
    { type: "text", x: 90, y: 1100, w: 900, h: 120, size: 56, fill: SOLEIL, key: "cvx.tpl.story.sub" } ] },
  { id: "banner", width: 1920, height: 1080, background: PERLE, layers: [
    { type: "rect", x: 0, y: 0, w: 640, h: 1080, fill: VIOLET }, { type: "ellipse", x: 120, y: 620, w: 420, h: 420, fill: SOLEIL },
    { type: "text", x: 740, y: 330, w: 1060, h: 240, size: 130, fill: NUIT, key: "cvx.tpl.banner.title", font: "Georgia" },
    { type: "text", x: 740, y: 640, w: 1060, h: 140, size: 54, fill: NUIT, key: "cvx.tpl.banner.sub" } ] },
  { id: "quote", width: 1080, height: 1350, background: SOLEIL, layers: [
    { type: "rect", x: 80, y: 80, w: 920, h: 1190, fill: PERLE }, { type: "rect", x: 140, y: 260, w: 140, h: 16, fill: ROSE },
    { type: "text", x: 140, y: 340, w: 800, h: 560, size: 84, fill: NUIT, key: "cvx.tpl.quote.title", font: "Georgia" },
    { type: "text", x: 140, y: 1080, w: 800, h: 80, size: 40, fill: NUIT, key: "cvx.tpl.quote.sub" } ] },
  { id: "event", width: 1080, height: 1350, background: NUIT, layers: [
    { type: "rect", x: 0, y: 0, w: 1080, h: 420, fill: ORANGE }, { type: "ellipse", x: 700, y: 240, w: 360, h: 360, fill: ROSE },
    { type: "text", x: 80, y: 120, w: 920, h: 240, size: 120, fill: NUIT, key: "cvx.tpl.event.title", font: "Impact" },
    { type: "text", x: 80, y: 520, w: 700, h: 100, size: 60, fill: PERLE, key: "cvx.tpl.event.sub" },
    { type: "text", x: 80, y: 1120, w: 920, h: 90, size: 48, fill: SOLEIL, key: "cvx.tpl.event.cta" } ] },
  { id: "product", width: 1080, height: 1080, background: TURQ, layers: [
    { type: "ellipse", x: 190, y: 150, w: 700, h: 700, fill: PERLE }, { type: "rect", x: 0, y: 900, w: 1080, h: 180, fill: NUIT },
    { type: "text", x: 80, y: 930, w: 920, h: 110, size: 72, fill: PERLE, key: "cvx.tpl.product.title", font: "Georgia" },
    { type: "text", x: 300, y: 440, w: 480, h: 120, size: 64, fill: NUIT, key: "cvx.tpl.product.sub" } ] },
  { id: "thanks", width: 1080, height: 1080, background: ROSE, layers: [
    { type: "ellipse", x: 140, y: 140, w: 800, h: 800, fill: PERLE, opacity: 0.35 },
    { type: "text", x: 120, y: 400, w: 840, h: 260, size: 150, fill: NUIT, key: "cvx.tpl.thanks.title", font: "Georgia" },
    { type: "text", x: 120, y: 720, w: 840, h: 100, size: 52, fill: NUIT, key: "cvx.tpl.thanks.sub" } ] },
  { id: "announce", width: 1920, height: 1080, background: NUIT, layers: [
    { type: "rect", x: 120, y: 120, w: 24, h: 840, fill: EME }, { type: "ellipse", x: 1360, y: 180, w: 440, h: 440, fill: VIOLET },
    { type: "text", x: 220, y: 280, w: 1100, h: 320, size: 150, fill: PERLE, key: "cvx.tpl.announce.title", font: "Impact" },
    { type: "text", x: 220, y: 700, w: 1100, h: 120, size: 56, fill: SOLEIL, key: "cvx.tpl.announce.sub" } ] },
];

/** A fresh one-page design from a template. `text` turns an i18n key into the sentence in the user's language. */
export function templateDoc(tpl: Template, text: (key: string) => string): GraphicDoc {
  let d = createDoc(tpl.width, tpl.height, tpl.background);
  const layers: Layer[] = tpl.layers.map((l, i) => {
    const base = { id: `t${i + 1}`, x: l.x, y: l.y, width: l.type === "text" ? l.w : l.w, height: l.h, rotation: 0, opacity: 1, visible: true, locked: false, fill: l.fill, provenance: { source: "manual" as const, note: "template:" + tpl.id } };
    if (l.type === "text") return { ...base, type: "text" as const, name: text(l.key).slice(0, 40) || "Texte", text: text(l.key), fontSize: l.size, ...(l.font && l.font !== "Inter" ? { fontFamily: l.font } : {}) };
    return { ...base, type: l.type, name: l.type === "rect" ? "Rectangle" : "Ellipse", opacity: l.opacity ?? 1 };
  });
  d = { ...d, layers }; assertDoc(d); return d;
}
export const templateKeys = (tpl: Template) => [`cvx.tpl.${tpl.id}`, ...tpl.layers.filter((l): l is Txt => l.type === "text").map((l) => l.key)];
