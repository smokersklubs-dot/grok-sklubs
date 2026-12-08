import type { CSSProperties } from "react";
import type { AvatarColor, CompanionColor } from "../types";
import { splitCompanion } from "../../../server/src/companions.ts";

/** Our palette. "ink" follows the theme (dark on light, light on dark) via CSS variables. */
export const COLORS: Record<AvatarColor, { bg: string; fg: string }> = {
  ink: { bg: "var(--ink)", fg: "var(--ink-fg)" },
  clay: { bg: "#a9634a", fg: "#ffffff" },
  ember: { bg: "#dd5230", fg: "#ffffff" },
  amber: { bg: "#c08310", fg: "#ffffff" },
  moss: { bg: "#5a8739", fg: "#ffffff" },
  teal: { bg: "#138a84", fg: "#ffffff" },
  sky: { bg: "#2c86cf", fg: "#ffffff" },
  indigo: { bg: "#525dd6", fg: "#ffffff" },
  plum: { bg: "#8c4ba6", fg: "#ffffff" },
  rose: { bg: "#cf4576", fg: "#ffffff" },
  slate: { bg: "#607086", fg: "#ffffff" },
};

/** The order the colour pickers show (blue first, then the cool colours; the warm ones last, « ember » at
 * the end). Every colour stays choosable and saved bots keep theirs; only the order and the new-bot default change. */
export const PICKER_COLORS: readonly AvatarColor[] = ["sky", "teal", "moss", "indigo", "slate", "ink", "plum", "rose", "amber", "clay", "ember"];
/** The colour a new bot starts with (« Créer un bot »): the palette's blue. */
export const NEW_BOT_COLOR: AvatarColor = "sky";

export function colorOf(color: string): { bg: string; fg: string } {
  return COLORS[color as AvatarColor] ?? COLORS.slate;
}

/** Readable text on a "#rrggbb" background: dark on light colours, white otherwise. */
function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.45 ? "#17181b" : "#ffffff";
}

/**
 * CSS custom properties that carry a bot's colour (its free colour when it has one) into a subtree, as `--bot` /
 * `--bot-fg`. A classic bot's colour is drawn on its character only and never paints the chrome (docs/DESIGN.md),
 * so `--accent` (buttons, bubbles, rules, halos) stays the palette's blue; `--bot` is there for the character's own art.
 */
export function accentStyle(color: string, custom?: string | null): CSSProperties {
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return { "--bot": custom, "--bot-fg": textOn(custom) } as CSSProperties;
  const c = colorOf(color);
  return { "--bot": c.bg, "--bot-fg": c.fg } as CSSProperties;
}

/** « Compagnons »: a swatch tint per companion colour, taken from the art (the fur's mid tone): the `--bot-*` tokens of
 * tokens.css (« La DA des compagnons », docs/DESIGN.md). */
export const COMPANION_TINT: Record<CompanionColor, string> = {
  violet: "#b46ddb", menthe: "#85d6a5", "bleu-ciel": "#8ab9ea", rose: "#f1829f",
  jaune: "#f6cd58", peche: "#f59d83", corail: "#f06f72", lilas: "#cb9be4",
  cerise: "#bc263b", orange: "#f17322", soleil: "#f7c12c", emeraude: "#0f8b4f",
  turquoise: "#1cafa8", nuit: "#1b2f5c", perle: "#f2eeea", charbon: "#313133",
};

const rgbOf = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hexOf = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
/** WCAG 2.x relative luminance and contrast ratio (https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio). */
function luminance(hex: string): number {
  const lin = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** `tint` moved toward `toward` until it reads at 4.5:1 on every one of `grounds` (AA for normal text). */
function readable(tint: string, toward: string, grounds: string[]): string {
  for (let t = 0; t <= 1.0001; t += 0.04) { const c = mix(tint, toward, t); if (grounds.every((g) => contrastRatio(c, g) >= 4.5)) return c; }
  return toward;
}
/** The text on a solid accent: the theme's dark or white, whichever reads better. */
const fgOn = (bg: string) => (contrastRatio(bg, "#ffffff") >= contrastRatio(bg, "#1e1c22") ? "#ffffff" : "#1e1c22");

/** The light and dark themes' grounds (tokens.css --surface, --bg, --surface-2) the accent must read on (a test keeps
 * them equal to tokens.css). */
export const LIGHT_GROUNDS = ["#fffdfb", "#f7f4f0", "#f3efea"];
export const DARK_GROUNDS = ["#1a191d", "#121115", "#232127"];

/**
 * « Compagnons » (« La DA des compagnons », docs/DESIGN.md): a companion bot's chat takes its accent
 * (send button, links, the owner's highlights) from its companion's colour, made readable (AA, 4.5:1) on each theme's
 * grounds: darker on the light theme, lighter on the dark one. The class `bot-accent` (styles/chat.css) picks the theme's pair.
 * Null for a bot with a free colour or a classic character: those keep the palette's blue.
 */
export function companionAccent(bot: { kind?: string; character?: { type?: string; companion?: string | null; customColor?: string | null } | null }): { className: string; style: CSSProperties } | null {
  const c = bot.character;
  if (bot.kind && bot.kind !== "agent") return null; // a group chat keeps the palette's blue
  if (!c || c.type !== "companion" || c.customColor) return null;
  const color = splitCompanion(c.companion)?.color;
  if (!color) return null;
  const tint = COMPANION_TINT[color];
  const l = readable(tint, "#1e1c22", LIGHT_GROUNDS);
  const d = readable(tint, "#f5f1ec", DARK_GROUNDS);
  return {
    className: "bot-accent",
    style: {
      "--bot-accent-l": l, "--bot-accent-fg-l": fgOn(l), "--bot-accent-hover-l": mix(l, "#1e1c22", 0.18), "--bot-accent-soft-l": mix(tint, "#fffdfb", 0.84),
      "--bot-accent-d": d, "--bot-accent-fg-d": fgOn(d), "--bot-accent-hover-d": mix(d, "#ffffff", 0.2), "--bot-accent-soft-d": mix(tint, "#121115", 0.84),
    } as CSSProperties,
  };
}
