import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Full screen for the bot's screen (ScreenFrame.tsx, TouchScreen.tsx): the Fullscreen API on the frame where the browser
 * allows it (`Element.requestFullscreen({ navigationUI: "hide" })`,
 * https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen), otherwise — Safari on iPhone has no
 * element full screen (see the compatibility table on that page), and an embedded view may refuse it — the frame is
 * pinned over the whole window with CSS (`.is-pseudo-full`: position fixed, inset 0, safe-area padding). Both count as
 * full screen for the rest of the viewer. The browser's own way out (Escape, the system back gesture) is followed through
 * `fullscreenchange`; Escape also leaves the CSS version.
 */
export type FullView = {
  ref: React.RefObject<HTMLDivElement | null>;
  full: boolean;
  /** The CSS fallback is in use (no Fullscreen API here). */
  pseudo: boolean;
  toggle: () => Promise<void>;
};

export const canFullscreen = () => typeof document !== "undefined" && !!document.fullscreenEnabled && typeof HTMLElement.prototype.requestFullscreen === "function";

export function useFullView(): FullView {
  const ref = useRef<HTMLDivElement>(null);
  const [real, setReal] = useState(false);
  const [pseudo, setPseudo] = useState(false);
  useEffect(() => {
    const on = () => setReal(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useEffect(() => {
    if (!pseudo) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setPseudo(false); };
    // Nothing behind the pinned frame scrolls or bounces meanwhile.
    const html = document.documentElement, before = html.style.overflow;
    html.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => { html.style.overflow = before; window.removeEventListener("keydown", key); };
  }, [pseudo]);
  const toggle = useCallback(async () => {
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => undefined); return; }
    if (pseudo) { setPseudo(false); return; }
    if (canFullscreen() && ref.current) {
      try { await ref.current.requestFullscreen({ navigationUI: "hide" }); return; } catch { /* refused: the CSS version below */ }
    }
    setPseudo(true);
  }, [pseudo]);
  return { ref, full: real || pseudo, pseudo, toggle };
}

/**
 * The height the on-screen keyboard covers at the bottom of the window, from the VisualViewport API
 * (https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport): the layout viewport's height minus the visible
 * part's bottom edge. 0 without a keyboard (or without the API). Under 80 px counts as 0 (browser bars moving).
 */
export function keyboardInset(innerHeight: number, vv: { height: number; offsetTop: number } | null | undefined): number {
  if (!vv) return 0;
  const inset = Math.round(innerHeight - (vv.height + vv.offsetTop));
  return inset >= 80 ? inset : 0;
}

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setInset(keyboardInset(window.innerHeight, vv));
    on();
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    return () => { vv.removeEventListener("resize", on); vv.removeEventListener("scroll", on); };
  }, []);
  return inset;
}

/**
 * Entering full screen on a phone held upright while the remote screen is wide: turn to landscape where the browser
 * allows it (`screen.orientation.lock`, which needs full screen,
 * https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/lock); returns false when it could not (Safari),
 * so the viewer suggests turning the phone instead.
 */
export async function preferLandscape(): Promise<boolean> {
  const o = (screen as Screen & { orientation?: ScreenOrientation & { lock?: (o: string) => Promise<void> } }).orientation;
  if (!o || o.type.startsWith("landscape")) return true;
  try { await o.lock?.("landscape"); return !!o.lock; } catch { return false; }
}
export function releaseOrientation() {
  try { (screen.orientation as ScreenOrientation & { unlock?: () => void } | undefined)?.unlock?.(); } catch { /* not locked */ }
}
