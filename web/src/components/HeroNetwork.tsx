/**
 * The landing hero's background: a living network of our team characters (hero/field.ts), full bleed behind the
 * headline. Decorative and simulated (no account data, nothing live): hidden from assistive tech. Loaded on demand
 * after the first paint (Landing.tsx), faded in once its characters are drawn; runs only while on screen and the tab
 * visible; under reduced motion it shows one settled frame.
 */
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../lib/useReducedMotion";
import { HeroField } from "./hero/field";
import { loadHeroLooks } from "./hero/looks";

const LOOKS = 36;

/** The headline block's text extent (badge, title, lead, buttons…), in the canvas's own pixels. */
function quietBox(host: HTMLElement | null, at: DOMRect): { x: number; y: number; w: number; h: number } | null {
  const copy = host?.querySelector(".ln-hero-copy");
  if (!copy) return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  const range = document.createRange();
  for (const el of Array.from(copy.children)) {
    range.selectNodeContents(el);
    const box = range.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    l = Math.min(l, box.left); t = Math.min(t, box.top); r = Math.max(r, box.right); b = Math.max(b, box.bottom);
  }
  return Number.isFinite(l) ? { x: l - at.left, y: t - at.top, w: r - l, h: b - t } : null;
}

export default function HeroNetwork({ host }: { host: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const field = useRef<HeroField | null>(null);
  const reduced = useReducedMotion();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const phone = matchMedia("(max-width: 699px)").matches;
    const f = new HeroField(canvas, { phone, dprCap: phone ? 1.75 : 2 });
    field.current = f;
    const box = () => { const r = canvas.getBoundingClientRect(); f.resize(r.width, r.height); f.setQuiet(quietBox(host.current, r)); };
    box();
    const signal = { stop: false };
    void loadHeroLooks(LOOKS, Math.min(2, Math.max(1, window.devicePixelRatio || 1)), signal).then((l) => {
      if (signal.stop) return;
      f.setLooks(l);
      box(); // the headline has its final size by now (fonts, entrance)
      setReady(true);
    });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(box) : null;
    ro?.observe(canvas);
    return () => { signal.stop = true; ro?.disconnect(); f.stop(); field.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Runs only while visible: on screen, tab shown, motion welcome.
  useEffect(() => {
    const f = field.current, canvas = ref.current;
    if (!f || !canvas || !ready) return;
    if (reduced) { f.still(); return; }
    let onScreen = true;
    const sync = () => { if (onScreen && document.visibilityState === "visible") f.start(); else f.stop(); };
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); sync(); }) : null;
    io?.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", sync); f.stop(); };
  }, [ready, reduced]);

  // The pointer, taps and the scroll, listened on the hero itself (the headline and buttons stay on top and usable).
  useEffect(() => {
    const el = host.current, canvas = ref.current;
    if (!el || !canvas || !ready || reduced) return;
    const at = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const move = (e: PointerEvent) => field.current?.setPointer(at(e));
    const leave = () => field.current?.setPointer(null);
    const down = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest("a, button, input, select, textarea, label, [role=button]")) return;
      const p = at(e);
      field.current?.tap(p.x, p.y);
    };
    const scroll = () => field.current?.setScroll(window.scrollY);
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", scroll);
    };
  }, [host, ready, reduced]);

  return <canvas ref={ref} className={`ln-net-canvas${ready ? " is-ready" : ""}`} aria-hidden="true" data-ready={ready ? "1" : undefined} />;
}
