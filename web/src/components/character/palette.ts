/** Colours derived from the bot's palette entry or custom colour (see Character.tsx). */
import { colorOf } from "../../lib/colors";

/** A friendly accent per body colour, for antenna tips and bows. */
export const ACCENT: Record<string, string> = {
  ink: "#ff7aa2", clay: "#ffd166", ember: "#ffd166", amber: "#ff7aa2", moss: "#ff9fb8", teal: "#ffc09f",
  sky: "#ffd166", indigo: "#ffb3cf", plum: "#ffd166", rose: "#ffe08a", slate: "#ffb3cf",
};

const HEX = /^#[0-9a-f]{6}$/i;

/** A valid "#rrggbb" or null. */
export function validHex(v: unknown): string | null {
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null;
}

function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Relative luminance (WCAG), 0 = black, 1 = white. */
function luminance(hex: string): number {
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgbOf(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hueOf(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return -1;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function palette(color: string, custom: string | null): Record<string, string> {
  const named = !custom;
  const bg = custom ?? colorOf(color).bg;
  const ink = named && color === "ink";
  // Custom colours: features switch to light on very dark bodies; very light bodies get a darker shade.
  const lum = custom ? luminance(custom) : 0.2;
  const dark = custom ? lum < 0.06 : false;
  const hue = custom ? hueOf(custom) : -1;
  const acc = named ? ACCENT[color] ?? ACCENT.slate : hue >= 25 && hue <= 75 ? "#ff7aa2" : "#ffd166";
  return {
    "--chr-body": bg,
    // Features drawn straight on the body (dot eyes, mouth, brows): a deep shade of the body.
    "--chr-feat": ink ? "var(--ink-fg)" : dark ? `color-mix(in srgb, ${bg} 25%, #ffffff)` : `color-mix(in srgb, ${bg} ${lum > 0.6 ? 12 : 22}%, #111215)`,
    "--chr-shade": ink ? "color-mix(in srgb, var(--ink) 70%, var(--ink-fg))" : dark ? `color-mix(in srgb, ${bg} 65%, #ffffff)` : `color-mix(in srgb, ${bg} 70%, #111215)`,
    "--chr-light": `color-mix(in srgb, ${bg} 30%, #ffffff)`,
    // The material's shade (Character.tsx Shading): the body's own colour pushed deep and slightly cool, never grey.
    "--chr-deep": `color-mix(in srgb, ${bg} 45%, #120c26)`,
    // Dots on a light backdrop: very light colours are deepened so the face stays readable.
    // Muse eye marks: light on the glow, dark when the body itself is very light.
    "--chr-eye": ink ? "var(--ink-fg)" : lum > 0.6 ? "#2a2c31" : "#ffffff",
    "--chr-dot-l": ink ? "var(--ink)" : lum > 0.5 ? `color-mix(in srgb, ${bg} 55%, #111215)` : bg,
    "--chr-dot-d": ink ? "var(--ink)" : lum < 0.08 ? `color-mix(in srgb, ${bg} 45%, #ffffff)` : lum > 0.5 ? bg : `color-mix(in srgb, ${bg} 72%, #ffffff)`,
    // A thin outline so very dark or very light custom colours never melt into the page.
    "--chr-rim": custom && lum < 0.06 ? "rgba(255,255,255,0.22)" : custom && lum > 0.75 ? "rgba(0,0,0,0.14)" : "transparent",
    "--chr-acc": acc,
    // The cap's brim: a deeper shade of the accent.
    "--chr-cap": `color-mix(in srgb, ${acc} 72%, #3a2a20)`,
  };
}

/** Euphoria's rainbow. */
export const RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffe14d", "#3ddc84", "#36b9ff", "#8b6cff", "#ff5fd2"];
