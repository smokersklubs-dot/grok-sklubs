import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { usePrefs } from "../state/prefs";
import { withBotTheme } from "../../shared/botTheme";
import { useBotTheme } from "./botTheme";

/** Sklubot's design tokens (web/src/styles/tokens.css), light and dark. */
const light = {
  bg: "#f5f6f7", surface: "#ffffff", surface2: "#eff1f3", surface3: "#e3e6ea",
  border: "#e0e3e7", borderStrong: "#c3c8cf",
  text: "#0a0b0d", text2: "#474c55", text3: "#5b6069",
  ink: "#0a0b0d", inkFg: "#ffffff",
  danger: "#c3244a", dangerSoft: "#fce8ed", warn: "#6b6100", warnSoft: "#fbf6cc",
  ok: "#127a4c", okSoft: "#dff5ea", info: "#1a50e0", infoSoft: "#e4ecff",
  focus: "#1d5bff", scrim: "rgba(5,6,8,0.45)", brand: "#1d5bff",
  userBubble: "#0a0b0d", userBubbleFg: "#ffffff",
};
const dark: typeof light = {
  bg: "#050607", surface: "#0e1012", surface2: "#16181b", surface3: "#202327",
  border: "#22252a", borderStrong: "#373b42",
  text: "#f4f5f7", text2: "#aab0b9", text3: "#8e949d",
  ink: "#f4f5f7", inkFg: "#0a0b0d",
  danger: "#d63a5e", dangerSoft: "#3a1624", warn: "#ffe94d", warnSoft: "#2e2a08",
  ok: "#4fd18b", okSoft: "#0f2e1f", info: "#7aa6ff", infoSoft: "#0f1e44",
  focus: "#7aa6ff", scrim: "rgba(0,0,0,0.62)", brand: "#1d5bff",
  userBubble: "#f4f5f7", userBubbleFg: "#0a0b0d",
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
