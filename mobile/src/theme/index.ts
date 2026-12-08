import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { usePrefs } from "../state/prefs";
import { withBotTheme } from "../../shared/botTheme";
import { useBotTheme } from "./botTheme";

/** Sklubot's design tokens (web/src/styles/tokens.css, « La DA des compagnons »: every colour comes from the bots),
 * light and dark. Blanc perle surfaces and charbon text in light; charbon surfaces and blanc perle text in dark; bleu
 * nuit (light) / blanc perle with charbon text (dark) for ink, the accent button and my messages (the DA boards);
 * the bots' colours for states and accents. */
const light = {
  bg: "#f7f4f0", surface: "#fffdfb", surface2: "#f3efea", surface3: "#e9e4de",
  border: "#e7e1da", borderStrong: "#cec6be",
  text: "#1e1c22", text2: "#4c4852", text3: "#605b66",
  ink: "#1b2f5c", inkFg: "#fffdfb",
  danger: "#b4233a", dangerSoft: "#fbe7ea", warn: "#7a5600", warnSoft: "#fcf1d4",
  ok: "#0d7a45", okSoft: "#e2f4e9", info: "#0b6a66", infoSoft: "#dcf2ef",
  focus: "#34569f", scrim: "rgba(27,24,33,0.45)", brand: "#1b2f5c", brandFg: "#ffffff",
  userBubble: "#1b2f5c", userBubbleFg: "#fffdfb",
};
const dark: typeof light = {
  bg: "#121115", surface: "#1a191d", surface2: "#232127", surface3: "#2d2b32",
  border: "#2e2c33", borderStrong: "#46434c",
  text: "#f5f1ec", text2: "#bab4bf", text3: "#9e98a4",
  ink: "#f2eeea", inkFg: "#1e1c22",
  danger: "#c8324a", dangerSoft: "#3a1a22", warn: "#f6cd58", warnSoft: "#2e2614",
  ok: "#85d6a5", okSoft: "#142a1e", info: "#5fcfc7", infoSoft: "#102b2a",
  focus: "#9cc4f0", scrim: "rgba(0,0,0,0.62)", brand: "#8ab9ea", brandFg: "#0f1b38",
  userBubble: "#f2eeea", userBubbleFg: "#1e1c22",
};
export type Colors = typeof light;
export const radius = { sm: 6, md: 10, lg: 14, xl: 20 };

/** Bot colours (web/src/lib/colors.ts). "ink" follows the theme. */
export const BOT_COLORS: Record<string, string> = {
  clay: "#a9634a", ember: "#dd5230", amber: "#c08310", moss: "#5a8739", teal: "#138a84",
  sky: "#2c86cf", indigo: "#525dd6", plum: "#8c4ba6", rose: "#cf4576", slate: "#607086",
};
export function botColor(color: string, custom: string | null | undefined, c: Colors): string {
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return custom;
  if (color === "ink") return c.ink;
  return BOT_COLORS[color] ?? BOT_COLORS.slate;
}

export function useTheme(): { c: Colors; dark: boolean } {
  const system = useColorScheme();
  const pref = usePrefs((p) => p.theme);
  const isDark = pref === "dark" || (pref === "system" && system === "dark");
  // L184: the owner's applied bot theme on top (off with « Thème du bot » in Réglages).
  const useIt = usePrefs((p) => p.botTheme);
  const applied = useBotTheme((s) => s.applied);
  const c = useMemo(() => (useIt && applied ? withBotTheme(isDark ? dark : light, isDark ? applied.dark : applied.light) : isDark ? dark : light), [useIt, applied, isDark]);
  return { c, dark: isDark };
}
export const themes = { light, dark };
