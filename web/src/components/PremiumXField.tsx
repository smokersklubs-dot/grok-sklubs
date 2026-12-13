import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "../lib/useReducedMotion";
import "./PremiumXField.css";

/**
 * Premium Light X-Field: decorative only, no analytics or WebGL, no paid call at runtime.
 * - `ambient` (the studios' first version, PR #130): token gradients only — soft halos and two diagonal light shafts.
 * - `page` (docs/experience/XFIELD-PAGES.md): the header of the pages — pastel mountains under a diagonal light « X »,
 *   made once with Higgsfield and served as static files (web/public/xfield). The still picture is a CSS background of an
 *   absolutely placed layer (no layout shift; the browser fetches only the size and theme it shows). On top, the
 *   10-second Higgsfield loop of the same scene (beams shimmer, mist drifts) fades in once it can play: muted, inline,
 *   looping, paused while off-screen or while the tab is hidden, and never loaded under reduced motion or Save-Data.
 * Hidden under forced colours.
 */
export function PremiumXField({ className = "", variant = "ambient" }: { className?: string; variant?: "ambient" | "page" }) {
  return (
    <div className={`premium-xfield is-${variant} ${className}`} aria-hidden="true">
      {variant === "page" && <XFieldLoop />}
      {variant === "page" && <span className="premium-xfield-beams" />}
    </div>
  );
}

const subscribeTheme = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const themeSnapshot = () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
const saveData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

function XFieldLoop() {
  const reduced = useReducedMotion();
  const theme = useSyncExternalStore(subscribeTheme, themeSnapshot, () => "light");
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const off = reduced || saveData();
  useEffect(() => {
    const v = ref.current;
    if (!v || off) return;
    setReady(false);
    let visible = true;
    const sync = () => { if (visible && document.visibilityState === "visible") void v.play().catch(() => undefined); else v.pause(); };
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }) : null;
    io?.observe(v);
    document.addEventListener("visibilitychange", sync);
    v.load();
    sync();
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", sync); v.pause(); };
  }, [off, theme]);
  if (off) return null;
  return (
    <video ref={ref} className={`premium-xfield-loop ${ready ? "is-ready" : ""}`} muted playsInline loop preload="none" tabIndex={-1}
      onPlaying={() => setReady(true)} disablePictureInPicture>
      <source src={`/xfield/xfield-${theme}-loop.webm`} type="video/webm" />
      <source src={`/xfield/xfield-${theme}-loop.mp4`} type="video/mp4" />
    </video>
  );
}
