/**
 * A stable badge for an app or a template: its initials on a colour taken from its id. No logo file, no external
 * request, no trademark: the colour and letters are computed, the same on every device. White text on a mid-dark
 * background keeps a WCAG AA contrast on every hue (checked by scripts/app-badge.test.mjs).
 */
export function badgeLetters(name: string): string {
  const words = name.split(/[\s._()/-]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return "?";
  const first = [...words[0]!].find((ch) => /[\p{L}\p{N}]/u.test(ch)) ?? "?";
  const second = words[1] ? ([...words[1]].find((ch) => /[\p{L}\p{N}]/u.test(ch)) ?? "") : "";
  return (first + second).toLocaleUpperCase();
}

export function badgeHue(id: string): number {
  let h = 7;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export const badgeColor = (id: string): string => `hsl(${badgeHue(id)} 52% 30%)`;

/** WCAG contrast ratio of white text on hsl(hue 52% 30%): used by the test, not at run time. */
export function badgeContrast(hue: number): number {
  const s = 0.52, l = 0.30;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  const lin = (v: number) => { const u = v + m; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return 1.05 / (lum + 0.05);
}
