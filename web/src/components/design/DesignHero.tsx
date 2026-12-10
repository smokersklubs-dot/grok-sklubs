/**
 * Design Studio — the page header of the Premium Light X-Field set: the Higgsfield mountains-and-light picture behind
 * the title (light or dark), and its 10 s seamless loop fading in once loaded. The still picture shows first (no
 * layout shift); the video is muted, inline, looping, paused when the header leaves the screen or the tab is hidden,
 * and never played under prefers-reduced-motion or Save-Data. Purely decorative (hidden from assistive tech).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const saveData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
const darkNow = () => document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);

export function DesignHero({ children, mascot, allowMotion=false }: { children: ReactNode; mascot?: ReactNode; allowMotion?:boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [dark, setDark] = useState(false);
  const [motion, setMotion] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setDark(darkNow());
    setMotion(allowMotion && !reduced() && !saveData());
    const obs = new MutationObserver(() => setDark(darkNow()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, [allowMotion]);

  useEffect(() => {
    const v = video.current, el = box.current;
    if (!motion || !v || !el) return;
    let visible = true;
    const sync = () => { if (visible && !document.hidden) void v.play().catch(() => undefined); else v.pause(); };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [motion, dark]);

  const name = dark ? "xfield-dark" : "xfield-light";
  return (
    <div ref={box} className="ds-hero">
      <div className="ds-hero-art" aria-hidden="true">
        <img src={`/xfield/${name}-1200.webp`} srcSet={`/xfield/${name}-1200.webp 1200w, /xfield/${name}-2400.webp 2400w`} sizes="100vw" alt="" />
        {motion && (
          <video key={name} ref={video} className={ready ? "is-ready" : undefined} muted playsInline loop autoPlay preload="metadata" poster={`/xfield/${name}-1200.webp`} onCanPlay={() => setReady(true)}>
            <source src={`/xfield/${name}-loop.webm`} type="video/webm" />
            <source src={`/xfield/${name}-loop.mp4`} type="video/mp4" />
          </video>
        )}
      </div>
      <div className="ds-hero-body">{children}</div>
      {mascot && <div className="ds-hero-mascot">{mascot}</div>}
    </div>
  );
}
