import type { Theme } from "../store";

const PREF_KEY = "sklubot.prefs";

interface Prefs { selectedId: string | null; detailsOpen: boolean; sidebarCollapsed: boolean; theme: Theme }

export function readPrefs(): Prefs {
  const base: Prefs = { selectedId: null, detailsOpen: true, sidebarCollapsed: false, theme: "system" };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      selectedId: typeof p.selectedId === "string" ? p.selectedId : null,
      detailsOpen: typeof p.detailsOpen === "boolean" ? p.detailsOpen : true,
      sidebarCollapsed: typeof p.sidebarCollapsed === "boolean" ? p.sidebarCollapsed : false,
      theme: p.theme === "light" || p.theme === "dark" ? p.theme : "system",
    };
  } catch {
    return base;
  }
}

export function writePrefs(patch: Partial<Prefs>): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ ...readPrefs(), ...patch }));
  } catch {
    /* storage unavailable: preferences just won't persist */
  }
}
