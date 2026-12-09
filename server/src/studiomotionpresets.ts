/**
 * The catalogue of motion-graphic presets (F21): titles, lower thirds, calls to action, lists, data, callouts, quotes,
 * social and product cards, graphic transitions, backgrounds and loops. Every design, timing and name here is the
 * team's own. A preset is a typed template (text, colour, number, list inputs with defaults and limits) that builds an
 * ordinary group of motion layers (studiolayers.ts) with keyframes: each one has an entrance (`enter` seconds), a hold
 * and an exit (`exit` seconds), so lengthening it only lengthens the hold. Colours default to the brand (@1, @2, @3).
 * Stored as a group with `preset` set: changing its inputs or length rebuilds it; « break apart » keeps the layers.
 *
 * This module must not import anything at run time (the editor, the bot tools and the tests share it).
 */
import type { StudioLayer, StudioLayerKey, StudioLayerEase } from "./studiolayers.js";

export const presetCategories = ["titles", "lower", "cta", "lists", "data", "callouts", "quotes", "social", "wipes", "loops"] as const;
export type PresetCategory = (typeof presetCategories)[number];
export const gridPlaces = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"] as const;
export type GridPlace = (typeof gridPlaces)[number];

export type PresetInput =
  | { kind: "text"; default: string; max: number }
  | { kind: "color"; default: string }
  | { kind: "number"; default: number; min: number; max: number }
  | { kind: "list"; default: string[]; max: number; itemMax: number };
export type PresetValues = Record<string, string | number | string[]>;

interface Build { v: PresetValues; len: number; enter: number; exit: number; hold: number; gid: string; seed: number }
export interface MotionPreset {
  id: string;
  category: PresetCategory;
  inputs: Record<string, PresetInput>;
  /** Seconds of the entrance and of the exit (the hold fills the rest). */
  enter: number;
  exit: number;
  /** Default length and the place on the 3 × 3 grid. */
  length: number;
  place: GridPlace | "full";
  /** Half width and half height of the design (shares of the frame), to keep it inside the safe area. */
  extent: [number, number];
  /** Children, in frame coordinates around the centre (0.5, 0.5), with times from the group's start. */
  build: (b: Build) => Omit<StudioLayer, "parent">[];
}

// Shared inputs.
const txt = (d: string, max = 80): PresetInput => ({ kind: "text", default: d, max });
const col = (d: string): PresetInput => ({ kind: "color", default: d });
const num = (d: number, min: number, max: number): PresetInput => ({ kind: "number", default: d, min, max });
const list = (d: string[], max = 5, itemMax = 60): PresetInput => ({ kind: "list", default: d, max, itemMax });
const s = (b: Build, k: string) => String(b.v[k] ?? "");
const n = (b: Build, k: string) => Number(b.v[k] ?? 0);
const l = (b: Build, k: string) => (b.v[k] as string[] | undefined) ?? [];

// Keyframe helpers (times from the layer's own start; always rising per property).
type Key = StudioLayerKey;
const k = (p: Key["p"], t: number, v: number | string, e?: StudioLayerEase): Key => ({ p, t: Math.round(t * 1000) / 1000, v, ...(e ? { e } : {}) });
/** In: from → to over the entrance; out: to → `away` over the exit (layer lasting `len`). */
function inOut(p: Key["p"], from: number | string, to: number | string, away: number | string, b: Build, delay = 0, e: StudioLayerEase = "out", len = b.len): Key[] {
  const t1 = Math.min(delay, Math.max(0, len - b.exit - 0.05));
  const t2 = Math.max(t1 + 0.01, Math.min(t1 + b.enter, len - b.exit - 0.01)), t3 = Math.max(t2 + 0.01, len - b.exit);
  return [k(p, t1, from, e), k(p, t2, to), k(p, t3, to, "in"), k(p, len, away)];
}
const fade = (b: Build, delay = 0) => inOut("opacity", 0, 1, 0, b, delay, "ease");
/** A loop during the hold: the property swings between `a` and `b` every `period` seconds (at most 20 swings). */
function loop(p: Key["p"], a: number, z: number, b: Build, period = 0.9): Key[] {
  const keys: Key[] = [k(p, 0, a)];
  const from = b.enter + 0.1, to = b.len - b.exit - 0.05;
  for (let t = from, i = 0; t < to && i < 40; t += period / 2, i++) keys.push(k(p, t, i % 2 ? a : z, "ease"));
  if (keys.at(-1)!.t < b.len) keys.push(k(p, b.len, a));
  return keys;
}
let counter = 0;
function layer(b: Build, kind: StudioLayer["kind"], props: Partial<StudioLayer>, keys: Key[] = []): Omit<StudioLayer, "parent"> {
  // Grouped by property (in order of first use), each property's keys in time order, one key per instant.
  const names = [...new Set(keys.map(x => x.p))];
  const sorted = names.flatMap(p => keys.filter(x => x.p === p).sort((x, y) => x.t - y.t).filter((x, i, all) => i === 0 || x.t > all[i - 1].t));
  return { id: `${b.gid}-${++counter % 1000}`, kind, start: 0, length: b.len, ...props, ...(sorted.length ? { keys: sorted } : {}) };
}
const text = (b: Build, t: string, props: Partial<StudioLayer>, keys: Key[] = []) => layer(b, "text", { text: t, ...props }, keys);
const shape = (b: Build, props: Partial<StudioLayer>, keys: Key[] = []) => layer(b, "shape", props, keys);

const titles: MotionPreset[] = [
  { id: "title-rise", category: "titles", enter: 0.7, exit: 0.45, length: 3, place: "mc", extent: [0.42, 0.12],
    inputs: { title: txt("Ton titre ici", 60), accent: col("@2"), ink: col("@3") },
    build: b => [
      text(b, s(b, "title"), { y: 0.48, w: 0.84, h: 0.12, size: 0.085, weight: 800, color: s(b, "ink"), reveal: "rise" }, inOut("progress", 0, 1, 1, b).concat(inOut("opacity", 1, 1, 0, b))),
      shape(b, { shape: "rect", y: 0.56, w: 0.2, h: 0.012, fill: s(b, "accent"), radius: 0.5 }, inOut("w", 0, 0.2, 0, b, 0.2, "back")),
    ] },
  { id: "title-pop", category: "titles", enter: 0.55, exit: 0.4, length: 3, place: "mc", extent: [0.42, 0.12],
    inputs: { title: txt("Grosse annonce", 50), accent: col("@2"), ink: col("#141414") },
    build: b => [
      shape(b, { shape: "rect", y: 0.5, w: 0.86, h: 0.14, fill: s(b, "accent"), radius: 0.25, rotation: -2 }, inOut("scale", 0, 1, 0, b, 0, "back")),
      text(b, s(b, "title"), { y: 0.5, w: 0.78, h: 0.12, size: 0.075, weight: 900, color: s(b, "ink"), upper: true }, inOut("scale", 0.6, 1, 0.8, b, 0.08, "spring").concat(fade(b, 0.08))),
    ] },
  { id: "title-type", category: "titles", enter: 1.1, exit: 0.35, length: 3.5, place: "mc", extent: [0.42, 0.1],
    inputs: { title: txt("Ce que personne ne dit", 60), ink: col("@3"), accent: col("@2") },
    build: b => [
      text(b, s(b, "title"), { y: 0.5, w: 0.84, h: 0.1, size: 0.07, weight: 700, font: "mono", color: s(b, "ink"), reveal: "letters" }, inOut("progress", 0, 1, 1, b, 0, "linear").concat(inOut("opacity", 1, 1, 0, b))),
      shape(b, { shape: "rect", x: 0.5, y: 0.565, w: 0.6, h: 0.008, fill: s(b, "accent") }, inOut("w", 0, 0.6, 0.6, b, 0.3).concat(inOut("opacity", 1, 1, 0, b))),
    ] },
  { id: "title-split", category: "titles", enter: 0.65, exit: 0.45, length: 3, place: "mc", extent: [0.42, 0.14],
    inputs: { line1: txt("La méthode", 40), line2: txt("en 3 étapes", 40), ink: col("@3"), accent: col("@2") },
    build: b => [
      text(b, s(b, "line1"), { y: 0.45, w: 0.84, h: 0.09, size: 0.07, weight: 800, color: s(b, "ink") }, inOut("x", 0.2, 0.5, 0.8, b).concat(fade(b))),
      text(b, s(b, "line2"), { y: 0.545, w: 0.84, h: 0.09, size: 0.07, weight: 800, color: s(b, "accent") }, inOut("x", 0.8, 0.5, 0.2, b, 0.1).concat(fade(b, 0.1))),
      shape(b, { shape: "ellipse", x: 0.5, y: 0.6, w: 0.025, h: 0.014, fill: s(b, "accent") }, inOut("scale", 0, 1, 0, b, 0.35, "back")),
    ] },
];

const lower: MotionPreset[] = [
  { id: "lower-bar", category: "lower", enter: 0.6, exit: 0.45, length: 4, place: "bl", extent: [0.36, 0.06],
    inputs: { name: txt("Camille Martin", 40), role: txt("Créatrice", 50), accent: col("@1"), ink: col("@3") },
    build: b => [
      shape(b, { shape: "rect", x: 0.5, y: 0.5, w: 0.72, h: 0.1, fill: s(b, "accent"), radius: 0.12 }, inOut("w", 0, 0.72, 0, b, 0, "out")),
      shape(b, { shape: "rect", x: 0.145, y: 0.5, w: 0.012, h: 0.08, fill: "@2" }, fade(b, 0.2)),
      text(b, s(b, "name"), { x: 0.53, y: 0.478, w: 0.62, h: 0.05, size: 0.04, weight: 800, align: "left", color: s(b, "ink") }, fade(b, 0.25)),
      text(b, s(b, "role"), { x: 0.53, y: 0.525, w: 0.62, h: 0.04, size: 0.026, weight: 500, align: "left", color: s(b, "ink") }, fade(b, 0.35)),
    ] },
  { id: "lower-card", category: "lower", enter: 0.55, exit: 0.4, length: 4, place: "bl", extent: [0.34, 0.065],
    inputs: { name: txt("Alex Dupont", 40), role: txt("Coach sportif", 50), accent: col("@2") },
    build: b => [
      shape(b, { shape: "rect", w: 0.68, h: 0.12, fill: "#ffffff", radius: 0.2, effects: [{ id: "shadow", amount: 0.45, color: "#000000", seed: 3 }] }, inOut("y", 0.56, 0.5, 0.53, b).concat(fade(b))),
      shape(b, { shape: "ellipse", x: 0.24, y: 0.5, w: 0.07, h: 0.04, fill: s(b, "accent") }, inOut("scale", 0, 1, 0, b, 0.15, "back")),
      text(b, s(b, "name"), { x: 0.56, y: 0.48, w: 0.5, h: 0.05, size: 0.036, weight: 800, align: "left", color: "#151515" }, fade(b, 0.2)),
      text(b, s(b, "role"), { x: 0.56, y: 0.522, w: 0.5, h: 0.04, size: 0.024, weight: 500, align: "left", color: "#555555" }, fade(b, 0.28)),
    ] },
  { id: "lower-line", category: "lower", enter: 0.8, exit: 0.4, length: 4, place: "bl", extent: [0.36, 0.06],
    inputs: { name: txt("Sam Leroy", 40), role: txt("Fondateur", 50), ink: col("@3"), accent: col("@2") },
    build: b => [
      shape(b, { shape: "line", x: 0.5, y: 0.505, w: 0.7, h: 0.01, stroke: s(b, "accent"), strokeWidth: 0.006 }, inOut("trim", 0, 1, 0, b, 0, "ease")),
      text(b, s(b, "name"), { x: 0.5, y: 0.475, w: 0.7, h: 0.05, size: 0.04, weight: 800, align: "left", color: s(b, "ink"), reveal: "wipe" }, inOut("progress", 0, 1, 1, b, 0.3).concat(fade(b, 0.3))),
      text(b, s(b, "role"), { x: 0.5, y: 0.535, w: 0.7, h: 0.04, size: 0.026, weight: 500, align: "left", color: s(b, "ink") }, inOut("y", 0.55, 0.535, 0.535, b, 0.45).concat(fade(b, 0.45))),
    ] },
  { id: "lower-tag", category: "lower", enter: 0.55, exit: 0.4, length: 4, place: "bl", extent: [0.34, 0.06],
    inputs: { name: txt("Léa Bernard", 40), role: txt("Invitée", 30), accent: col("@2"), ink: col("@3") },
    build: b => [
      text(b, s(b, "name"), { x: 0.5, y: 0.48, w: 0.66, h: 0.06, size: 0.045, weight: 900, align: "left", color: s(b, "ink"), effects: [{ id: "shadow", amount: 0.6, color: "#000000", seed: 4 }] }, inOut("x", 0.45, 0.5, 0.5, b).concat(fade(b))),
      shape(b, { shape: "rect", x: 0.3, y: 0.535, w: 0.26, h: 0.04, fill: s(b, "accent"), radius: 0.5 }, inOut("scale", 0, 1, 0, b, 0.15, "back")),
      text(b, s(b, "role"), { x: 0.3, y: 0.535, w: 0.24, h: 0.035, size: 0.022, weight: 800, color: "#141414", upper: true }, fade(b, 0.25)),
    ] },
];

const cta: MotionPreset[] = [
  { id: "cta-follow", category: "cta", enter: 0.5, exit: 0.35, length: 3.5, place: "bc", extent: [0.3, 0.05],
    inputs: { label: txt("Abonne-toi", 30), accent: col("@1"), ink: col("@3") },
    build: b => [
      shape(b, { shape: "rect", w: 0.5, h: 0.075, fill: s(b, "accent"), radius: 0.5 }, inOut("scale", 0.3, 1, 0.3, b, 0, "back").concat(fade(b))),
      text(b, s(b, "label"), { w: 0.44, h: 0.06, size: 0.034, weight: 800, color: s(b, "ink") }, loop("scale", 1, 1.08, b).concat(fade(b, 0.1))),
    ] },
  { id: "cta-link", category: "cta", enter: 0.5, exit: 0.35, length: 3.5, place: "bc", extent: [0.3, 0.07],
    inputs: { label: txt("Lien en bio", 30), accent: col("@2"), ink: col("@3") },
    build: b => [
      text(b, s(b, "label"), { y: 0.47, w: 0.6, h: 0.06, size: 0.045, weight: 900, color: s(b, "ink"), effects: [{ id: "shadow", amount: 0.6, color: "#000000", seed: 5 }] }, inOut("scale", 0.7, 1, 0.9, b, 0, "back").concat(fade(b))),
      shape(b, { shape: "arrow", y: 0.54, w: 0.05, h: 0.05, points: [[0.5, 0], [0.5, 1]], stroke: s(b, "accent"), strokeWidth: 0.008 }, loop("y", 0.53, 0.55, b, 0.7).concat(fade(b, 0.2))),
    ] },
  { id: "cta-comment", category: "cta", enter: 0.5, exit: 0.35, length: 3.5, place: "bc", extent: [0.32, 0.07],
    inputs: { label: txt("Dis-moi en commentaire", 40), accent: col("@3"), ink: col("#151515") },
    build: b => [
      shape(b, { shape: "rect", w: 0.64, h: 0.085, fill: s(b, "accent"), radius: 0.4 }, inOut("scale", 0, 1, 0, b, 0, "back").concat(loop("rotation", -1.5, 1.5, b, 1.1))),
      shape(b, { shape: "polygon", sides: 3, x: 0.35, y: 0.548, w: 0.04, h: 0.025, rotation: 180, fill: s(b, "accent") }, fade(b, 0.1)),
      text(b, s(b, "label"), { w: 0.58, h: 0.06, size: 0.03, weight: 700, color: s(b, "ink") }, fade(b, 0.15)),
    ] },
  { id: "cta-save", category: "cta", enter: 0.5, exit: 0.35, length: 3.5, place: "bc", extent: [0.3, 0.06],
    inputs: { label: txt("Enregistre pour plus tard", 40), accent: col("@2"), ink: col("@3") },
    build: b => [
      shape(b, { shape: "star", sides: 5, x: 0.27, w: 0.06, h: 0.034, fill: s(b, "accent") }, inOut("rotation", -90, 0, 30, b, 0, "back").concat(loop("scale", 1, 1.2, b, 0.8))),
      text(b, s(b, "label"), { x: 0.55, w: 0.5, h: 0.06, size: 0.03, weight: 800, align: "left", color: s(b, "ink"), reveal: "words" }, inOut("progress", 0, 1, 1, b, 0.1).concat(fade(b))),
    ] },
];

const MAX_ITEMS = 5;
const listItems = (b: Build, max = MAX_ITEMS) => l(b, "items").slice(0, max);
const lists: MotionPreset[] = [
  { id: "list-steps", category: "lists", enter: 1.4, exit: 0.4, length: 5, place: "mc", extent: [0.42, 0.22],
    inputs: { items: list(["Repérer l’idée", "Filmer simplement", "Couper le superflu"]), accent: col("@2"), ink: col("@3") },
    build: b => listItems(b).flatMap((item, i, all) => {
      const y = 0.5 + (i - (all.length - 1) / 2) * 0.085, delay = i * 0.25;
      return [
        shape(b, { shape: "ellipse", x: 0.16, y, w: 0.075, h: 0.042, fill: s(b, "accent") }, inOut("scale", 0, 1, 0, b, delay, "back")),
        text(b, String(i + 1), { x: 0.16, y, w: 0.06, h: 0.04, size: 0.028, weight: 900, color: "#141414" }, fade(b, delay)),
        text(b, item, { x: 0.56, y, w: 0.66, h: 0.06, size: 0.034, weight: 700, align: "left", color: s(b, "ink") }, inOut("x", 0.6, 0.56, 0.56, b, delay + 0.05).concat(fade(b, delay + 0.05))),
      ];
    }) },
  { id: "list-check", category: "lists", enter: 1.4, exit: 0.4, length: 5, place: "mc", extent: [0.42, 0.22],
    inputs: { items: list(["Lumière naturelle", "Son propre", "Accroche courte"]), accent: col("@2"), ink: col("@3") },
    build: b => listItems(b).flatMap((item, i, all) => {
      const y = 0.5 + (i - (all.length - 1) / 2) * 0.085, delay = i * 0.3;
      return [
        shape(b, { shape: "line", x: 0.16, y, w: 0.05, h: 0.03, points: [[0, 0.5], [0.38, 1], [1, 0]], stroke: s(b, "accent"), strokeWidth: 0.009 }, inOut("trim", 0, 1, 1, b, delay, "ease").concat(inOut("opacity", 1, 1, 0, b))),
        text(b, item, { x: 0.56, y, w: 0.66, h: 0.06, size: 0.034, weight: 700, align: "left", color: s(b, "ink") }, fade(b, delay + 0.1)),
      ];
    }) },
  { id: "list-timeline", category: "lists", enter: 1.6, exit: 0.4, length: 5, place: "mc", extent: [0.44, 0.12],
    inputs: { items: list(["Rush", "Montage", "Export"], 4, 24), accent: col("@2"), ink: col("@3") },
    build: b => {
      const items = listItems(b, 4);
      return [
        shape(b, { shape: "line", y: 0.5, w: 0.8, h: 0.01, stroke: s(b, "ink"), strokeWidth: 0.004 }, inOut("trim", 0, 1, 1, b, 0, "ease").concat(inOut("opacity", 1, 1, 0, b))),
        ...items.flatMap((item, i) => {
          const x = 0.1 + (items.length === 1 ? 0.4 : i * 0.8 / (items.length - 1)), delay = 0.3 + i * 0.3;
          return [
            shape(b, { shape: "ellipse", x, y: 0.5, w: 0.04, h: 0.022, fill: s(b, "accent") }, inOut("scale", 0, 1, 0, b, delay, "back")),
            text(b, item, { x, y: 0.455, w: 0.22, h: 0.04, size: 0.026, weight: 700, color: s(b, "ink") }, inOut("y", 0.47, 0.455, 0.455, b, delay).concat(fade(b, delay))),
          ];
        }),
      ];
    } },
  { id: "list-cards", category: "lists", enter: 1.4, exit: 0.4, length: 5, place: "mc", extent: [0.4, 0.24],
    inputs: { items: list(["Idée", "Script", "Tournage"]), accent: col("@1"), ink: col("@3") },
    build: b => listItems(b).flatMap((item, i, all) => {
      const y = 0.5 + (i - (all.length - 1) / 2) * 0.1, delay = i * 0.25;
      return [
        shape(b, { shape: "rect", y, w: 0.74, h: 0.08, fill: s(b, "accent"), radius: 0.2, rotation: i % 2 ? 1.5 : -1.5 }, inOut("x", 1.4, 0.5, -0.4, b, delay)),
        text(b, item, { y, w: 0.66, h: 0.06, size: 0.034, weight: 800, color: s(b, "ink") }, inOut("x", 1.4, 0.5, -0.4, b, delay)),
      ];
    }) },
];

const parseNumbers = (items: string[]) => items.map(i => Number(String(i).replace(",", ".").replace(/[^0-9.-]/g, "")) || 0);
const data: MotionPreset[] = [
  { id: "data-counter", category: "data", enter: 1.5, exit: 0.4, length: 3.5, place: "mc", extent: [0.4, 0.12],
    inputs: { value: num(12500, -1e9, 1e9), prefix: txt("", 6), suffix: txt(" vues", 12), label: txt("en une semaine", 50), accent: col("@2"), ink: col("@3") },
    build: b => [
      layer(b, "text", { y: 0.47, w: 0.84, h: 0.1, size: 0.09, weight: 900, color: s(b, "accent"), count: { from: 0, to: n(b, "value"), prefix: s(b, "prefix"), suffix: s(b, "suffix") } },
        inOut("progress", 0, 1, 1, b, 0, "out").concat(inOut("opacity", 1, 1, 0, b))),
      text(b, s(b, "label"), { y: 0.55, w: 0.8, h: 0.05, size: 0.032, weight: 600, color: s(b, "ink") }, fade(b, 0.3)),
    ] },
  { id: "data-bars", category: "data", enter: 1.3, exit: 0.4, length: 4.5, place: "mc", extent: [0.42, 0.2],
    inputs: { labels: list(["Lun", "Mar", "Mer", "Jeu"], 6, 12), values: list(["30", "55", "42", "80"], 6, 12), accent: col("@2"), ink: col("@3") },
    build: b => {
      const labels = l(b, "labels").slice(0, 6), values = parseNumbers(l(b, "values").slice(0, labels.length));
      const top = Math.max(1, ...values.map(Math.abs)), gap = 0.8 / Math.max(1, labels.length);
      return labels.flatMap((label, i) => {
        const x = 0.1 + gap * (i + 0.5), h = 0.28 * Math.abs(values[i] ?? 0) / top, delay = i * 0.15;
        return [
          shape(b, { shape: "rect", x, y: 0.64, ay: 1, w: gap * 0.62, h, fill: s(b, "accent"), radius: 0.15 }, inOut("h", 0, h, 0, b, delay, "back")),
          text(b, label, { x, y: 0.67, w: gap, h: 0.03, size: 0.022, weight: 600, color: s(b, "ink") }, fade(b, delay)),
          text(b, String(l(b, "values")[i] ?? ""), { x, y: 0.62 - h, w: gap, h: 0.03, size: 0.024, weight: 800, color: s(b, "ink") }, fade(b, delay + 0.3)),
        ];
      });
    } },
  { id: "data-ring", category: "data", enter: 1.4, exit: 0.4, length: 4, place: "mc", extent: [0.24, 0.16],
    inputs: { percent: num(72, 0, 100), label: txt("de réussite", 40), accent: col("@2"), ink: col("@3") },
    build: b => [
      shape(b, { shape: "ring", y: 0.47, w: 0.4, h: 0.225, fill: "#4a4466", stroke: s(b, "accent"), strokeWidth: 0.022, opacity: 1 }, inOut("trim", 0, n(b, "percent") / 100, n(b, "percent") / 100, b, 0, "out").concat(fade(b))),
      layer(b, "text", { y: 0.47, w: 0.3, h: 0.08, size: 0.06, weight: 900, color: s(b, "ink"), count: { from: 0, to: n(b, "percent"), suffix: " %" } }, inOut("progress", 0, 1, 1, b, 0, "out").concat(fade(b))),
      text(b, s(b, "label"), { y: 0.62, w: 0.6, h: 0.04, size: 0.03, weight: 600, color: s(b, "ink") }, fade(b, 0.4)),
    ] },
  { id: "data-line", category: "data", enter: 1.6, exit: 0.4, length: 4.5, place: "mc", extent: [0.42, 0.18],
    inputs: { values: list(["10", "14", "12", "22", "30", "41"], 12, 12), label: txt("Abonnés par mois", 40), accent: col("@2"), ink: col("@3") },
    build: b => {
      const values = parseNumbers(l(b, "values").slice(0, 12)), lo = Math.min(...values), hi = Math.max(...values);
      const points = values.map((v, i): [number, number] => [values.length > 1 ? i / (values.length - 1) : 0.5, hi === lo ? 0.5 : 1 - (v - lo) / (hi - lo)]);
      return [
        shape(b, { shape: "line", y: 0.52, w: 0.78, h: 0.22, points: points.length > 1 ? points : [[0, 0.5], [1, 0.5]], stroke: s(b, "accent"), strokeWidth: 0.008 }, inOut("trim", 0, 1, 1, b, 0, "ease").concat(inOut("opacity", 1, 1, 0, b))),
        shape(b, { shape: "line", y: 0.645, w: 0.78, h: 0.01, stroke: s(b, "ink"), strokeWidth: 0.002, opacity: 0.6 }, fade(b)),
        text(b, s(b, "label"), { y: 0.36, w: 0.78, h: 0.05, size: 0.032, weight: 700, align: "left", color: s(b, "ink") }, fade(b)),
      ];
    } },
  { id: "data-compare", category: "data", enter: 1.2, exit: 0.4, length: 4, place: "mc", extent: [0.4, 0.18],
    inputs: { left: txt("Avant", 20), leftValue: num(35, 0, 1e9), right: txt("Après", 20), rightValue: num(90, 0, 1e9), accent: col("@2"), ink: col("@3") },
    build: b => {
      const top = Math.max(1, n(b, "leftValue"), n(b, "rightValue")), hl = 0.28 * n(b, "leftValue") / top, hr = 0.28 * n(b, "rightValue") / top;
      return [
        shape(b, { shape: "rect", x: 0.33, y: 0.64, ay: 1, w: 0.2, h: hl, fill: s(b, "ink"), opacity: 0.55, radius: 0.12 }, inOut("h", 0, hl, 0, b, 0, "back")),
        shape(b, { shape: "rect", x: 0.67, y: 0.64, ay: 1, w: 0.2, h: hr, fill: s(b, "accent"), radius: 0.12 }, inOut("h", 0, hr, 0, b, 0.2, "back")),
        layer(b, "text", { x: 0.33, y: 0.61 - hl, w: 0.3, h: 0.04, size: 0.034, weight: 900, color: s(b, "ink"), count: { from: 0, to: n(b, "leftValue") } }, inOut("progress", 0, 1, 1, b).concat(fade(b))),
        layer(b, "text", { x: 0.67, y: 0.61 - hr, w: 0.3, h: 0.04, size: 0.034, weight: 900, color: s(b, "accent"), count: { from: 0, to: n(b, "rightValue") } }, inOut("progress", 0, 1, 1, b, 0.2).concat(fade(b, 0.2))),
        text(b, s(b, "left"), { x: 0.33, y: 0.675, w: 0.3, h: 0.04, size: 0.028, weight: 700, color: s(b, "ink") }, fade(b)),
        text(b, s(b, "right"), { x: 0.67, y: 0.675, w: 0.3, h: 0.04, size: 0.028, weight: 700, color: s(b, "ink") }, fade(b, 0.2)),
      ];
    } },
];

/** Callouts point at a spot of the picture (px, py: shares of the frame), so they are placed on the whole frame. */
const spot = (b: Build) => [n(b, "px"), n(b, "py")] as const;
const callouts: MotionPreset[] = [
  { id: "call-circle", category: "callouts", enter: 0.7, exit: 0.35, length: 3, place: "full", extent: [0.5, 0.5],
    inputs: { px: num(0.5, 0, 1), py: num(0.45, 0, 1), size: num(0.25, 0.05, 0.8), accent: col("@2") },
    build: b => { const [x, y] = spot(b), r = n(b, "size"); return [
      shape(b, { shape: "ellipse", x, y, w: r, h: r * 0.5625 * 1.1, fill: "none", stroke: s(b, "accent"), strokeWidth: 0.008, rotation: -8 }, inOut("trim", 0, 1, 1, b, 0, "ease").concat(inOut("opacity", 1, 1, 0, b))),
    ]; } },
  { id: "call-arrow", category: "callouts", enter: 0.6, exit: 0.35, length: 3, place: "full", extent: [0.5, 0.5],
    inputs: { px: num(0.5, 0, 1), py: num(0.45, 0, 1), label: txt("Regarde ici", 30), accent: col("@2"), ink: col("@3") },
    build: b => { const [x, y] = spot(b), fromLeft = x > 0.5; return [
      shape(b, { shape: "arrow", x: fromLeft ? x - 0.14 : x + 0.14, y: y - 0.06, w: 0.22, h: 0.1, points: fromLeft ? [[0, 0], [0.45, 0.25], [0.9, 0.9]] : [[1, 0], [0.55, 0.25], [0.1, 0.9]], stroke: s(b, "accent"), strokeWidth: 0.008 }, inOut("trim", 0, 1, 1, b, 0, "ease").concat(inOut("opacity", 1, 1, 0, b))),
      text(b, s(b, "label"), { x: fromLeft ? x - 0.22 : x + 0.22, y: y - 0.13, w: 0.36, h: 0.04, size: 0.03, weight: 800, color: s(b, "ink"), effects: [{ id: "shadow", amount: 0.6, color: "#000000", seed: 6 }] }, fade(b, 0.2)),
    ]; } },
  { id: "call-box", category: "callouts", enter: 0.5, exit: 0.35, length: 3, place: "full", extent: [0.5, 0.5],
    inputs: { px: num(0.5, 0, 1), py: num(0.45, 0, 1), width: num(0.4, 0.05, 1), height: num(0.12, 0.03, 1), accent: col("@2") },
    build: b => { const [x, y] = spot(b); return [
      shape(b, { shape: "rect", x, y, w: n(b, "width"), h: n(b, "height"), fill: s(b, "accent"), opacity: 0.28, radius: 0.1, blend: "screen" }, inOut("w", 0, n(b, "width"), n(b, "width"), b, 0, "ease").concat(fade(b))),
      shape(b, { shape: "rect", x, y, w: n(b, "width"), h: n(b, "height"), fill: "none", stroke: s(b, "accent"), strokeWidth: 0.005, radius: 0.1 }, inOut("trim", 0, 1, 1, b, 0.1, "ease").concat(inOut("opacity", 1, 1, 0, b))),
    ]; } },
  { id: "call-pin", category: "callouts", enter: 0.6, exit: 0.35, length: 3, place: "full", extent: [0.5, 0.5],
    inputs: { px: num(0.5, 0, 1), py: num(0.45, 0, 1), label: txt("Ici !", 30), accent: col("@2"), ink: col("#141414") },
    build: b => { const [x, y] = spot(b); return [
      shape(b, { shape: "ellipse", x, y, w: 0.03, h: 0.017, fill: s(b, "accent") }, inOut("scale", 0, 1, 0, b, 0, "back").concat(loop("opacity", 1, 0.55, b, 0.8))),
      shape(b, { shape: "line", x, y: y - 0.05, w: 0.01, h: 0.09, points: [[0.5, 1], [0.5, 0]], stroke: s(b, "accent"), strokeWidth: 0.004 }, inOut("trim", 0, 1, 1, b, 0.1).concat(inOut("opacity", 1, 1, 0, b))),
      shape(b, { shape: "rect", x, y: y - 0.115, w: 0.3, h: 0.045, fill: s(b, "accent"), radius: 0.5 }, inOut("scale", 0, 1, 0, b, 0.25, "back")),
      text(b, s(b, "label"), { x, y: y - 0.115, w: 0.28, h: 0.04, size: 0.026, weight: 800, color: s(b, "ink") }, fade(b, 0.3)),
    ]; } },
];

const quotes: MotionPreset[] = [
  { id: "quote-card", category: "quotes", enter: 0.9, exit: 0.45, length: 5, place: "mc", extent: [0.42, 0.18],
    inputs: { quote: txt("On n’apprend qu’en faisant.", 160), author: txt("Une créatrice", 40), accent: col("@2"), ink: col("@3") },
    build: b => [
      text(b, "“", { x: 0.16, y: 0.38, w: 0.2, h: 0.1, size: 0.16, weight: 900, font: "serif", color: s(b, "accent") }, inOut("scale", 0, 1, 0, b, 0, "back")),
      text(b, s(b, "quote"), { y: 0.48, w: 0.76, h: 0.15, size: 0.052, weight: 600, font: "serif", color: s(b, "ink"), reveal: "words" }, inOut("progress", 0, 1, 1, b, 0.15).concat(inOut("opacity", 1, 1, 0, b))),
      text(b, "— " + s(b, "author"), { x: 0.5, y: 0.6, w: 0.76, h: 0.04, size: 0.028, weight: 600, align: "right", color: s(b, "accent") }, fade(b, 0.6)),
    ] },
  { id: "quote-key", category: "quotes", enter: 0.8, exit: 0.4, length: 4, place: "mc", extent: [0.42, 0.12],
    inputs: { before: txt("La clé, c’est la", 60), word: txt("régularité", 30), accent: col("@2"), ink: col("@3") },
    build: b => [
      text(b, s(b, "before"), { y: 0.46, w: 0.84, h: 0.07, size: 0.055, weight: 700, color: s(b, "ink") }, fade(b)),
      shape(b, { shape: "rect", y: 0.54, w: 0.62, h: 0.08, fill: s(b, "accent"), radius: 0.15, rotation: -1.5, ax: 0 , x: 0.19 }, inOut("w", 0, 0.62, 0, b, 0.3, "out")),
      text(b, s(b, "word"), { y: 0.54, w: 0.58, h: 0.07, size: 0.06, weight: 900, color: "#141414" }, fade(b, 0.45)),
    ] },
  { id: "quote-minimal", category: "quotes", enter: 0.9, exit: 0.45, length: 4.5, place: "mc", extent: [0.42, 0.14],
    inputs: { quote: txt("Fais simple, puis fais mieux.", 160), ink: col("@3"), accent: col("@2") },
    build: b => [
      text(b, s(b, "quote"), { y: 0.48, w: 0.8, h: 0.14, size: 0.05, weight: 400, font: "serif", color: s(b, "ink"), reveal: "rise" }, inOut("progress", 0, 1, 1, b).concat(inOut("opacity", 1, 1, 0, b))),
      shape(b, { shape: "line", y: 0.585, w: 0.18, h: 0.01, stroke: s(b, "accent"), strokeWidth: 0.003 }, inOut("trim", 0, 1, 0, b, 0.4, "ease")),
    ] },
  { id: "quote-stamp", category: "quotes", enter: 0.45, exit: 0.35, length: 3, place: "mc", extent: [0.38, 0.1],
    inputs: { quote: txt("À retenir", 40), accent: col("@2"), ink: col("@2") },
    build: b => [
      shape(b, { shape: "rect", w: 0.62, h: 0.11, fill: "none", stroke: s(b, "accent"), strokeWidth: 0.008, radius: 0.08, rotation: -6 }, inOut("scale", 2, 1, 1.1, b, 0, "out").concat(fade(b))),
      text(b, s(b, "quote"), { w: 0.56, h: 0.09, size: 0.06, weight: 900, color: s(b, "ink"), upper: true, rotation: -6 }, inOut("scale", 2, 1, 1.1, b, 0, "out").concat(fade(b))),
    ] },
];

const social: MotionPreset[] = [
  { id: "social-notif", category: "social", enter: 0.5, exit: 0.4, length: 3.5, place: "tc", extent: [0.42, 0.06],
    inputs: { title: txt("Nouveau message", 40), message: txt("Ta vidéo a été partagée 120 fois", 80), accent: col("@1") },
    build: b => [
      shape(b, { shape: "rect", w: 0.84, h: 0.1, fill: "#f4f4f6", radius: 0.22, effects: [{ id: "shadow", amount: 0.4, color: "#000000", seed: 7 }] }, inOut("y", 0.38, 0.5, 0.38, b, 0, "back").concat(fade(b))),
      shape(b, { shape: "rect", x: 0.16, w: 0.08, h: 0.045, fill: s(b, "accent"), radius: 0.3 }, inOut("y", 0.38, 0.5, 0.38, b, 0, "back").concat(fade(b))),
      text(b, s(b, "title"), { x: 0.56, w: 0.64, h: 0.04, size: 0.026, weight: 800, align: "left", color: "#141414" }, inOut("y", 0.36, 0.48, 0.36, b, 0, "back").concat(fade(b))),
      text(b, s(b, "message"), { x: 0.56, w: 0.64, h: 0.04, size: 0.022, weight: 500, align: "left", color: "#444444" }, inOut("y", 0.4, 0.52, 0.4, b, 0, "back").concat(fade(b))),
    ] },
  { id: "social-chat", category: "social", enter: 1.5, exit: 0.4, length: 5, place: "mc", extent: [0.42, 0.2],
    inputs: { items: list(["Tu as vu ma vidéo ?", "Oui, trop bien !", "Je partage"], 4, 60), accent: col("@1") },
    build: b => listItems(b, 4).flatMap((msg, i, all) => {
      const mine = i % 2 === 1, y = 0.5 + (i - (all.length - 1) / 2) * 0.085, delay = i * 0.45, x = mine ? 0.6 : 0.4;
      return [
        shape(b, { shape: "rect", x, y, w: 0.56, h: 0.065, fill: mine ? s(b, "accent") : "#ececf0", radius: 0.45 }, inOut("scale", 0, 1, 0.9, b, delay, "back").concat(fade(b, delay))),
        text(b, msg, { x, y, w: 0.5, h: 0.05, size: 0.025, weight: 600, color: mine ? "#ffffff" : "#1a1a1a" }, fade(b, delay + 0.1)),
      ];
    }) },
  { id: "social-price", category: "social", enter: 0.55, exit: 0.4, length: 3.5, place: "mr", extent: [0.2, 0.08],
    inputs: { price: txt("29 €", 16), label: txt("Offre du jour", 30), accent: col("@2") },
    build: b => [
      shape(b, { shape: "rect", w: 0.36, h: 0.12, fill: s(b, "accent"), radius: 0.18, ay: 0, y: 0.44 }, inOut("scale", 0, 1, 0, b, 0, "spring").concat(loop("rotation", -2, 2, b, 1.2))),
      text(b, s(b, "price"), { y: 0.49, w: 0.32, h: 0.06, size: 0.06, weight: 900, color: "#141414" }, inOut("scale", 0, 1, 0, b, 0.15, "back")),
      text(b, s(b, "label"), { y: 0.535, w: 0.32, h: 0.03, size: 0.02, weight: 700, color: "#141414", upper: true }, fade(b, 0.25)),
    ] },
  { id: "social-split", category: "social", enter: 0.9, exit: 0.4, length: 4, place: "full", extent: [0.5, 0.5],
    inputs: { left: txt("Avant", 20), right: txt("Après", 20), accent: col("@3") },
    build: b => [
      shape(b, { shape: "line", y: 0.5, w: 0.01, h: 1, points: [[0.5, 0], [0.5, 1]], stroke: s(b, "accent"), strokeWidth: 0.005 }, inOut("x", 0.98, 0.5, 0.5, b, 0, "ease").concat(fade(b))),
      shape(b, { shape: "ellipse", y: 0.5, w: 0.07, h: 0.04, fill: s(b, "accent") }, inOut("x", 0.98, 0.5, 0.5, b, 0, "ease").concat(fade(b))),
      text(b, s(b, "left"), { x: 0.25, y: 0.12, w: 0.4, h: 0.05, size: 0.035, weight: 900, color: s(b, "accent"), upper: true, effects: [{ id: "shadow", amount: 0.6, color: "#000000", seed: 8 }] }, fade(b, 0.4)),
      text(b, s(b, "right"), { x: 0.75, y: 0.12, w: 0.4, h: 0.05, size: 0.035, weight: 900, color: s(b, "accent"), upper: true, effects: [{ id: "shadow", amount: 0.6, color: "#000000", seed: 8 }] }, fade(b, 0.5)),
    ] },
];

const wipes: MotionPreset[] = [
  { id: "wipe-panels", category: "wipes", enter: 0.45, exit: 0.45, length: 1.1, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("@1"), second: col("@2") },
    build: b => [
      shape(b, { shape: "rect", y: 0.5, w: 1.02, h: 1.02, fill: s(b, "second") }, inOut("x", -0.6, 0.5, 1.6, b, 0, "ease")),
      shape(b, { shape: "rect", y: 0.5, w: 1.02, h: 1.02, fill: s(b, "first") }, inOut("x", -0.6, 0.5, 1.6, b, 0.08, "ease")),
    ] },
  { id: "wipe-dots", category: "wipes", enter: 0.5, exit: 0.4, length: 1.1, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("@1"), second: col("@2") },
    build: b => [
      shape(b, { shape: "ellipse", w: 2.4, h: 2.4 * 0.5625, fill: s(b, "second") }, inOut("scale", 0, 1, 1, b, 0, "out").concat(inOut("opacity", 1, 1, 0, b))),
      shape(b, { shape: "ellipse", w: 2.4, h: 2.4 * 0.5625, fill: s(b, "first") }, inOut("scale", 0, 1, 1, b, 0.1, "out").concat(inOut("opacity", 1, 1, 0, b))),
    ] },
  { id: "wipe-stripes", category: "wipes", enter: 0.5, exit: 0.45, length: 1.2, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("@1"), second: col("@2") },
    build: b => [0, 1, 2, 3, 4].map(i => shape(b, { shape: "rect", y: 0.1 + i * 0.2, w: 1.6, h: 0.205, rotation: -12, fill: i % 2 ? s(b, "second") : s(b, "first") },
      inOut("x", i % 2 ? 1.8 : -0.8, 0.5, i % 2 ? -0.8 : 1.8, b, i * 0.04, "ease"))) },
  { id: "logo-sting", category: "wipes", enter: 0.7, exit: 0.4, length: 2, place: "full", extent: [0.5, 0.5],
    inputs: { name: txt("Ta marque", 30), first: col("@1"), second: col("@2"), ink: col("@3") },
    build: b => [
      layer(b, "solid", { fill: s(b, "first") }, fade(b)),
      ...[0, 1, 2, 3, 4, 5].map(i => shape(b, { shape: "ellipse", w: 0.03, h: 0.017, fill: s(b, "second") },
        inOut("x", 0.5, 0.5 + Math.cos(i * 1.047) * 0.3, 0.5 + Math.cos(i * 1.047) * 0.34, b, 0.2).concat(inOut("y", 0.5, 0.5 + Math.sin(i * 1.047) * 0.17, 0.5 + Math.sin(i * 1.047) * 0.19, b, 0.2), fade(b, 0.2)))),
      text(b, s(b, "name"), { w: 0.8, h: 0.1, size: 0.08, weight: 900, color: s(b, "ink"), effects: [{ id: "shine", amount: 0.7, color: "#ffffff", speed: 1, seed: 9 }] }, inOut("scale", 0.5, 1, 1.1, b, 0, "spring").concat(fade(b))),
    ] },
];

const loops: MotionPreset[] = [
  { id: "loop-gradient", category: "loops", enter: 0.4, exit: 0.4, length: 5, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("@1"), second: col("@2"), third: col("@3"), speed: num(1, 0, 4) },
    build: b => [layer(b, "background", { bg: "gradient", fill: s(b, "first"), color: s(b, "second"), stroke: s(b, "third"), speed: n(b, "speed"), seed: b.seed }, fade(b))] },
  { id: "loop-clouds", category: "loops", enter: 0.4, exit: 0.4, length: 5, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("@1"), second: col("@2"), third: col("@3"), speed: num(1, 0, 4) },
    build: b => [layer(b, "background", { bg: "clouds", fill: s(b, "first"), color: s(b, "second"), stroke: s(b, "third"), speed: n(b, "speed"), seed: b.seed }, fade(b))] },
  { id: "loop-particles", category: "loops", enter: 0.4, exit: 0.4, length: 5, place: "full", extent: [0.5, 0.5],
    inputs: { first: col("#0d0b1f"), second: col("@2"), third: col("@3"), speed: num(1, 0, 4) },
    build: b => [
      layer(b, "background", { bg: "stars", fill: s(b, "first"), color: s(b, "second"), stroke: s(b, "third"), speed: n(b, "speed"), seed: b.seed }, fade(b)),
      layer(b, "background", { bg: "shapes", fill: s(b, "first"), color: s(b, "second"), stroke: s(b, "third"), speed: n(b, "speed"), seed: b.seed + 1, blend: "screen", opacity: 0.6 }, inOut("opacity", 0, 0.6, 0, b, 0, "ease")),
    ] },
  { id: "loop-beat-bars", category: "loops", enter: 0.4, exit: 0.4, length: 5, place: "bc", extent: [0.4, 0.08],
    inputs: { accent: col("@2"), bars: num(9, 3, 16) },
    build: b => Array.from({ length: Math.round(n(b, "bars")) }, (_, i) => {
      const count = Math.round(n(b, "bars")), all = { length: count };
      const x = 0.5 + (i - (all.length - 1) / 2) * (0.72 / all.length), h = 0.03 + 0.06 * ((i * 7919) % 5) / 4;
      return shape(b, { shape: "rect", x, y: 0.56, ay: 1, w: 0.72 / all.length * 0.6, h, fill: s(b, "accent"), radius: 0.4, pulse: 0.4 + 0.6 * (((i * 31) % 7) / 6) }, inOut("scale", 0, 1, 0, b, i * 0.03, "back"));
    }) },
];

// CS03.1: original editable motion recipes, using the native renderer.
const advanced: MotionPreset[] = [
  { id: "title-cinema", category: "titles", enter: .8, exit: .45, length: 4, place: "mc", extent: [.43,.18],
    inputs: { title: txt("Un nouveau chapitre", 55), label: txt("Présentation", 45), accent: col("@2"), ink: col("@3") },
    build: b => [
      shape(b,{shape:"rect",w:.86,h:.28,fill:"@1",opacity:.88,radius:.05},inOut("opacity",0,.88,0,b)),
      shape(b,{shape:"rect",y:.395,w:.12,h:.007,fill:s(b,"accent")},inOut("w",0,.12,0,b,.1)),
      text(b,s(b,"label"),{y:.43,w:.78,h:.045,size:.025,weight:600,color:s(b,"accent"),upper:true},fade(b,.12)),
      text(b,s(b,"title"),{y:.505,w:.78,h:.10,size:.07,weight:800,color:s(b,"ink"),font:"serif",reveal:"rise"},inOut("progress",0,1,1,b,.18).concat(fade(b,.18))),
      shape(b,{shape:"rect",y:.60,w:.36,h:.004,fill:s(b,"accent")},inOut("w",0,.36,0,b,.3))
    ] },
  { id: "list-flow", category:"lists", enter:1.2, exit:.4, length:5, place:"mc", extent:[.4,.23],
    inputs:{title:txt("Le processus",45),items:list(["Préparer","Composer","Livrer"],4,30),accent:col("@2"),ink:col("@3")},
    build:b=>{
      const items=listItems(b,4),top=.40,step=.085;
      return [
        text(b,s(b,"title"),{y:.30,w:.8,h:.06,size:.04,weight:800,color:s(b,"ink")},fade(b)),
        ...items.flatMap((item,i)=>{
          const y=top+i*step,delay=.15+i*.18;
          return [
            ...(i? [shape(b,{shape:"line",x:.18,y:y-step/2,w:.01,h:step-.035,points:[[.5,0],[.5,1]],stroke:s(b,"accent"),strokeWidth:.005},inOut("trim",0,1,1,b,delay).concat(fade(b,delay)))]:[]),
            shape(b,{shape:"ellipse",x:.18,y,w:.045,h:.045,fill:s(b,"accent")},inOut("scale",0,1,0,b,delay,"out")),
            text(b,String(i+1),{x:.18,y,w:.05,h:.035,size:.022,weight:800,color:"#141414"},fade(b,delay)),
            shape(b,{shape:"rect",x:.54,y,w:.63,h:.064,fill:"@1",radius:.12},fade(b,delay)),
            text(b,item,{x:.54,y,w:.57,h:.052,size:.03,color:s(b,"ink"),align:"left",weight:600},fade(b,delay+.08))
          ];
        })
      ];
    } },
  { id:"social-launch", category:"social", enter:.75, exit:.45, length:4, place:"mc", extent:[.41,.2],
    inputs:{name:txt("Nom du produit",45),message:txt("Votre promesse",65),label:txt("Découvrir",24),accent:col("@2"),ink:col("@3")},
    build:b=>[
      shape(b,{shape:"rect",w:.80,h:.34,radius:.06,fill:"@1"},inOut("scale",.94,1,.97,b).concat(fade(b))),
      text(b,s(b,"name"),{y:.40,w:.70,h:.075,size:.055,color:s(b,"ink"),weight:800},fade(b,.1)),
      text(b,s(b,"message"),{y:.49,w:.68,h:.075,size:.032,color:s(b,"ink"),weight:500},fade(b,.25)),
      shape(b,{shape:"rect",y:.60,w:.42,h:.065,radius:.3,fill:s(b,"accent")},inOut("scale",.85,1,.9,b,.35).concat(fade(b,.35))),
      text(b,s(b,"label"),{y:.60,w:.38,h:.054,size:.03,color:"#141414",weight:800},fade(b,.4))
    ] }
];
export const motionPresets: MotionPreset[] = [...titles, ...lower, ...cta, ...lists, ...data, ...callouts, ...quotes, ...social, ...wipes, ...loops, ...advanced];
export const presetById = (id: string) => motionPresets.find(p => p.id === id);

/** The inputs of one use of a preset: missing ones take their default, wrong ones are refused with a message (English, for the bot). */
export function presetValues(preset: MotionPreset, given: Record<string, unknown> = {}): { values: PresetValues } | { error: string } {
  const values: PresetValues = {};
  for (const key of Object.keys(given)) if (!(key in preset.inputs)) return { error: `Unknown input "${key}" for ${preset.id}. Inputs: ${Object.keys(preset.inputs).join(", ")}.` };
  for (const [key, input] of Object.entries(preset.inputs)) {
    const v = given[key] ?? input.default;
    if (input.kind === "text" && (typeof v !== "string" || v.length > input.max)) return { error: `"${key}" must be a text of at most ${input.max} characters.` };
    if (input.kind === "color" && (typeof v !== "string" || !/^(#[0-9a-f]{6}|@[123])$/i.test(v))) return { error: `"${key}" must be a colour like #ff8800 (or @1, @2, @3 for the brand colours).` };
    if (input.kind === "number" && (typeof v !== "number" || !Number.isFinite(v) || v < input.min || v > input.max)) return { error: `"${key}" must be a number from ${input.min} to ${input.max}.` };
    if (input.kind === "list" && (!Array.isArray(v) || !v.length || v.length > input.max || v.some(i => typeof i !== "string" || i.length > input.itemMax))) return { error: `"${key}" must be a list of 1 to ${input.max} texts.` };
    values[key] = Array.isArray(v) ? [...v] : v as string | number;
  }
  return { values };
}

export interface PresetPlacement { id: string; start: number; length?: number; place?: GridPlace; values?: Record<string, unknown>; backdrop?: boolean; seed?: number }
export interface SafeMargins { top: number; bottom: number; left: number; right: number }
const gridXY: Record<GridPlace, [number, number]> = { tl: [0, 0], tc: [0.5, 0], tr: [1, 0], ml: [0, 0.5], mc: [0.5, 0.5], mr: [1, 0.5], bl: [0, 1], bc: [0.5, 1], br: [1, 1] };

/**
 * The layers of a preset placed at `start` for `length` seconds (the hold shrinks first; the entrance and exit keep their
 * speed), inside the safe area. The group is `gid`; its children are named after it. Returns an error in English.
 */
export function buildPreset(p: PresetPlacement, gid: string, safe: SafeMargins): { layers: StudioLayer[] } | { error: string } {
  const preset = presetById(p.id);
  if (!preset) return { error: `Unknown preset "${p.id}".` };
  const checked = presetValues(preset, p.values ?? {});
  if ("error" in checked) return checked;
  const min = preset.enter + preset.exit + 0.2;
  const len = Math.round(Math.max(min, Math.min(60, p.length ?? preset.length)) * 1000) / 1000;
  const b: Build = { v: checked.values, len, enter: preset.enter, exit: preset.exit, hold: len - preset.enter - preset.exit, gid, seed: (p.seed ?? 1) % 100000 };
  counter = 0;
  const children = preset.build(b).map(c => ({ ...c, parent: gid })) as StudioLayer[];
  let x = 0.5, y = 0.5, scale = 1;
  if (preset.place !== "full") {
    // A design wider or taller than the safe area is shrunk around its centre (the group's scale) so it fits.
    const roomX = (1 - safe.left - safe.right) / 2, roomY = (1 - safe.top - safe.bottom) / 2;
    scale = Math.floor(Math.min(1, roomX / preset.extent[0], roomY / preset.extent[1]) * 1000) / 1000;
    const ex = preset.extent[0] * scale, ey = preset.extent[1] * scale;
    const [gx, gy] = gridXY[p.place ?? preset.place];
    x = Math.min(1 - safe.right - ex, Math.max(safe.left + ex, gx));
    y = Math.min(1 - safe.bottom - ey, Math.max(safe.top + ey, gy));
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const group: StudioLayer = { id: gid, kind: "group", name: preset.id, start: round(p.start), length: len,
    ...(round(x) !== 0.5 ? { x: round(x) } : {}), ...(round(y) !== 0.5 ? { y: round(y) } : {}), ...(scale < 1 ? { scale } : {}),
    preset: { id: preset.id, values: { ...checked.values, ...(p.place ? { place: p.place } : {}), ...(p.backdrop ? { backdrop: 1 } : {}) } } };
  // An opaque backdrop behind the design when it is not laid over footage.
  const backdrop: StudioLayer[] = p.backdrop && preset.place !== "full"
    ? [{ id: gid + "-bg", kind: "background", parent: gid, start: 0, length: len, bg: "gradient", fill: "@1", color: "#120f2a", stroke: "@1", speed: 0.5, seed: 2,
      x: 0.5 - (x - 0.5), y: 0.5 - (y - 0.5) }] : [];
  return { layers: [group, ...backdrop, ...children] };
}

/** The place and backdrop stored with a preset group (so a rebuild keeps them). */
export function placementOf(group: StudioLayer): PresetPlacement | null {
  if (!group.preset) return null;
  const { place, backdrop, ...values } = group.preset.values;
  return { id: group.preset.id, start: group.start, length: group.length, values,
    ...(typeof place === "string" && (gridPlaces as readonly string[]).includes(place) ? { place: place as GridPlace } : {}), ...(backdrop ? { backdrop: true } : {}) };
}
