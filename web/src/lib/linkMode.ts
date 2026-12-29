/**
 * « Relier cet ordinateur »: which situation the page is in, so it shows ONE obvious next action (RelayLink.tsx).
 *
 *  - "app":      inside the Ollobu desktop app, with its « Relier » bridge (1.2.0 and newer: window.sklubotDesktop.relay);
 *  - "old_app":  inside an older desktop app (1.0.x, 1.1.x). Those add window.sklubotDesktop ({ isDesktop, setBadge,
 *                focus }: companion/src/preload/web-preload.js at the desktop-v1.1.1 tag) but no `relay`. If even that
 *                bridge is missing, Electron's default user agent still says "Electron/…" next to the app's name;
 *  - "browser":  a browser on a computer: open the app with the link below, or download it;
 *  - "phone":    a phone or tablet: say where to do it.
 * Pure (tested in web/scripts/link-easy.test.mjs).
 */
export type LinkMode = "app" | "old_app" | "browser" | "phone";

/** The one link that opens the desktop app at « Relier cet ordinateur » (companion/src/main/deep-link.js). It carries
 *  nothing: no code, no account, no server. The app asks its own question, for the account signed in there. */
export const OPEN_APP_LINK = "sklubot://relier";

/** How long the page waits for the browser to hand over to the app before saying « Rien ne s'est ouvert ? ». */
export const OPEN_APP_WAIT_MS = 2500;

export interface LinkEnv {
  /** window.sklubotDesktop as found (any shape). */
  desktop: unknown;
  userAgent: string;
  os: "windows" | "mac" | "linux" | "android" | "ios" | null;
}

/** An Electron window of the Ollobu app (its default user agent names the app and Electron). */
export const isSklubotElectronUa = (ua: string): boolean => /\bElectron\/\d/.test(ua) && /(?:sklubot|ollobu)/i.test(ua);

export function linkMode(e: LinkEnv): LinkMode {
  const d = e.desktop as { isDesktop?: unknown; relay?: { link?: unknown; status?: unknown } } | null | undefined;
  const relay = d && typeof d === "object" ? d.relay : undefined;
  if (relay && typeof relay.link === "function" && typeof relay.status === "function") return "app";
  if ((d && typeof d === "object" && d.isDesktop === true) || isSklubotElectronUa(e.userAgent)) return "old_app";
  if (e.os === "windows" || e.os === "mac" || e.os === "linux") return "browser";
  return "phone";
}

/**
 * After « Ouvrir l'appli Ollobu »: did the browser hand over to another program? When it does, the page loses the
 * focus (blur) or is hidden (visibilitychange). Still focused after OPEN_APP_WAIT_MS: the app is probably not
 * installed (or too old to know the link), so the page offers the download. Returns a function that stops watching.
 */
export function watchAppOpening(target: { addEventListener: Window["addEventListener"]; removeEventListener: Window["removeEventListener"] }, doc: { addEventListener: Document["addEventListener"]; removeEventListener: Document["removeEventListener"]; visibilityState?: string }, onResult: (opened: boolean) => void, wait = OPEN_APP_WAIT_MS, timers: { set: (f: () => void, ms: number) => unknown; clear: (id: unknown) => void } = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) }): () => void {
  let left = false;
  const onBlur = () => { left = true; };
  const onVis = () => { if (doc.visibilityState === "hidden") left = true; };
  target.addEventListener("blur", onBlur);
  doc.addEventListener("visibilitychange", onVis);
  const stop = () => {
    timers.clear(timer);
    target.removeEventListener("blur", onBlur);
    doc.removeEventListener("visibilitychange", onVis);
  };
  const timer = timers.set(() => { stop(); onResult(left); }, wait);
  return stop;
}
