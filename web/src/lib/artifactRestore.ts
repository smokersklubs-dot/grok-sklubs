import type { ArtifactTab } from "./artifactTabs";

/**
 * A reload, or a phone putting the tab back after it freed its memory, must not close the page being edited.
 * The open page is remembered for this tab only (sessionStorage, so it never reaches another tab or device and is
 * gone when the tab is closed). The address stays clean: no token in it, none in the history.
 */
const KEY = "sklubot.openArtifact";
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export interface RememberedArtifact { token: string; title: string; botId: string }

/** Pages only: a web or desktop tab belongs to a live session that a reload does not bring back. */
export function rememberArtifact(tab: ArtifactTab | null): void {
  try {
    if (tab && !tab.kind && !tab.url && TOKEN.test(tab.token)) {
      sessionStorage.setItem(KEY, JSON.stringify({ token: tab.token, title: tab.title, botId: tab.botId } satisfies RememberedArtifact));
    } else sessionStorage.removeItem(KEY);
  } catch { /* storage refused (private mode): the page is simply not remembered */ }
}

export function recalledArtifact(): RememberedArtifact | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<RememberedArtifact>;
    return typeof v.token === "string" && TOKEN.test(v.token) && typeof v.title === "string" && typeof v.botId === "string"
      ? { token: v.token, title: v.title, botId: v.botId } : null;
  } catch { return null; }
}

export function forgetArtifact(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing to forget */ }
}
