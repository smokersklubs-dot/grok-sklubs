/**
 * Installing the web app (PWA) on a phone, without the APK that Samsung's Auto Blocker and Google Play Protect block.
 *
 *  - `beforeinstallprompt` (Chromium browsers only, non-standard): the browser says the app can be installed; the event
 *    is kept and its `prompt()` shows the browser's own install dialog, once.
 *    https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent
 *    https://web.dev/learn/pwa/installation-prompt
 *  - `appinstalled`: the app was installed (from our button or from the browser's menu).
 *    https://developer.mozilla.org/en-US/docs/Web/API/Window/appinstalled_event
 *  - `(display-mode: standalone)`: the page already runs as the installed app.
 *    https://developer.mozilla.org/en-US/docs/Web/CSS/@media/display-mode
 *
 * Browsers without the event (Firefox, Safari…) get written steps instead (AndroidInstall.tsx). Nothing here is invented:
 * when the event never comes, no button is shown.
 */
import { useSyncExternalStore } from "react";

/** The fields of BeforeInstallPromptEvent we use (MDN above): `prompt()` and `userChoice`. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallState { available: boolean; installed: boolean }
let deferred: InstallPromptEvent | null = null;
let state: InstallState = { available: false, installed: false };
const listeners = new Set<() => void>();
const set = (next: InstallState) => { state = next; for (const l of listeners) l(); };

/** Keeps the browser's install offer for our own button. Called once at start-up (main.tsx), before the event fires. */
export function listenForInstallPrompt(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("beforeinstallprompt", (e) => {
    // MDN: preventDefault() keeps the event so `prompt()` can be called later from a button the person touches.
    e.preventDefault();
    offerInstall(e as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => { deferred = null; set({ available: false, installed: true }); });
}

/** Stores an install offer (the browser's event, or a stand-in in the dev gallery). */
export function offerInstall(e: InstallPromptEvent): void {
  deferred = e;
  set({ ...state, available: true });
}

/** Shows the browser's install dialog. `prompt()` works only once per event, so the offer is spent either way. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = deferred;
  if (!e) return "unavailable";
  deferred = null;
  set({ ...state, available: false });
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === "accepted") set({ available: false, installed: true });
    return outcome;
  } catch {
    return "unavailable";
  }
}

/** True when this page already runs as the installed app (or as the Android app's window). */
export function runsInstalled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches;
  } catch {
    return false;
  }
}

/** `available`: our button can open the browser's install dialog; `installed`: done in this visit. */
export function useInstallPrompt(): InstallState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);
}

export type AndroidBrowser = "chrome" | "samsung" | "firefox" | "other";

/** The Android browser, from its user-agent string (Samsung Internet says "SamsungBrowser", Firefox "Firefox"). */
export function androidBrowser(ua: string): AndroidBrowser {
  if (/SamsungBrowser\//.test(ua)) return "samsung";
  if (/Firefox\//.test(ua)) return "firefox";
  // Edge (EdgA), Opera (OPR), and in-app browsers also say "Chrome": their menus differ, so they get the general hint.
  if (/EdgA\/|OPR\/|OPT\/|YaBrowser\/|UCBrowser\/|; wv\)/.test(ua)) return "other";
  if (/Chrome\//.test(ua)) return "chrome";
  return "other";
}
