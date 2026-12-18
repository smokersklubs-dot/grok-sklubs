/**
 * The landing page's shared parts (Landing.tsx and components/landing/*): the `{brand}`-aware text lookup, the
 * visibility hooks every moving section uses (nothing ticks while a section is off screen or the tab is hidden, and
 * nothing ticks at all under prefers-reduced-motion), the section heading with its gradient half, the companion picture
 * (animated loop when one exists, still picture otherwise), the lazy scene video and the toast.
 */
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { BRAND } from "../../brand";
import { useT, type Key, type Vars } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { companionLoopSrc, companionSrc, markCompanionLoopMissing, type CompanionMood } from "../character/companion";

/** `t` with the product name filled in (`{brand}`), so renaming the product is a change to brand.ts only. */
export function useLt(): (key: Key, vars?: Vars) => string {
  const t = useT();
  return useCallback((key: Key, vars?: Vars) => t(key, { brand: BRAND, ...vars }), [t]);
}

export const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** True while the element is on screen (always true without IntersectionObserver). `once`: stays true once seen. */
export function useInView(ref: RefObject<Element | null>, { margin = "0px", once = false }: { margin?: string; once?: boolean } = {}): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const io = new IntersectionObserver((es) => {
      const hit = es.some((e) => e.isIntersecting);
      setOn(hit);
      if (hit && once) io.disconnect();
    }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin, once]);
  return on;
}

/** True while the tab is shown. */
export function usePageVisible(): boolean {
  const [on, setOn] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  useEffect(() => {
    const f = () => setOn(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  return on;
}

/** A section may move: on screen, tab shown and motion welcome. */
export function useLive(ref: RefObject<Element | null>, margin = "0px"): boolean {
  const seen = useInView(ref, { margin });
  const shown = usePageVisible();
  const reduced = useReducedMotion();
  return seen && shown && !reduced;
}

/** Calls `fn` every `ms` while `active` (the latest `fn`, without restarting the clock). */
export function useEvery(active: boolean, ms: number, fn: () => void): void {
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => cb.current(), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}

/** Timeouts that are all cleared when the component goes (or when `clear()` is called). */
export function useTimers(): { later: (fn: () => void, ms: number) => void; clear: () => void } {
  const ids = useRef<number[]>([]);
  const clear = useCallback(() => { for (const id of ids.current) window.clearTimeout(id); ids.current = []; }, []);
  const later = useCallback((fn: () => void, ms: number) => { ids.current.push(window.setTimeout(fn, ms)); }, []);
  useEffect(() => clear, [clear]);
  return useMemo(() => ({ later, clear }), [later, clear]);
}

/** A text whose `{name}` placeholders become React nodes (a bold name, a gradient word), in any word order. */
export function nodes(text: string, parts: Record<string, ReactNode>): ReactNode {
  return text.split(/(\{\w+\})/).map((p, i) => {
    const m = /^\{(\w+)\}$/.exec(p);
    return <Fragment key={i}>{m && m[1] in parts ? parts[m[1]] : p}</Fragment>;
  });
}

/** A section heading: the small label, the title with its second half in the gradient, an optional lead. */
export function Heading({ id, eyebrow, title, grad, lead, center = true }: { id: string; eyebrow: string; title: string; grad: string; lead?: string; center?: boolean }) {
  return (
    <header className={`lx-head ln-reveal${center ? " is-center" : ""}`}>
      <p className="lx-eyebrow">{eyebrow}</p>
      <h2 id={id} className="lx-h2">{title} <span className="lx-g">{grad}</span></h2>
      {lead && <p className="lx-lead">{lead}</p>}
    </header>
  );
}

/** « Exemple », « Démonstration », « Simulation »: what a mock shows is illustrated, never a real figure. */
export function DemoTag({ label }: { label: string }) {
  return <span className="lx-demo">{label}</span>;
}

/**
 * A companion: its loop for `mood` when it has one (still picture under reduced motion or without loops). Sized for
 * `size` CSS pixels (the 256 px file on large or sharp screens).
 */
export function Companion({ id, mood = "idle", size, className, alt = "", lazy = false }: { id: string; mood?: CompanionMood; size: number; className?: string; alt?: string; lazy?: boolean }) {
  const reduced = useReducedMotion();
  // A loop this server cannot serve (404) falls back to the still picture, once for the whole page.
  const [still, setStill] = useState(false);
  const src = (px: 96 | 256) => (reduced || still ? companionSrc(id, px) : companionLoopSrc(id, mood, px));
  const onError = () => { if (!still && !reduced) { markCompanionLoopMissing(id); setStill(true); } };
  return (
    <img className={className} src={src(256)} srcSet={`${src(96)} 96w, ${src(256)} 256w`} sizes={`${Math.round(size)}px`} onError={onError}
      width={Math.round(size)} height={Math.round(size)} alt={alt} draggable={false} decoding="async" loading={lazy ? "lazy" : undefined} />
  );
}

export const VIDEO_BASE = "/landing/video";

/**
 * A short scene (web/public/landing/video, never in the bundle): nothing is downloaded until it comes on screen, it
 * plays muted and inline while visible and pauses off screen or in a hidden tab; under reduced motion it does not
 * start by itself (its controls are shown instead).
 */
export function SceneVideo({ name, label, className }: { name: string; label: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const src = `${VIDEO_BASE}/${name}.mp4`;
    let seen = false;
    const sync = () => {
      if (seen && !v.getAttribute("src")) v.src = src;
      if (seen && !reduced && document.visibilityState === "visible") void v.play().catch(() => undefined);
      else v.pause();
    };
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { seen = es.some((e) => e.isIntersecting); sync(); }, { threshold: 0.25 }) : null;
    io?.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", sync); v.pause(); };
  }, [name, reduced]);
  return <video ref={ref} className={className} muted loop playsInline preload="none" poster={`${VIDEO_BASE}/${name}.jpg`} aria-label={label} controls={reduced} />;
}

const ToastCtx = createContext<(text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

/** The page's one toast (a polite live region): what a demo button just did. */
export function ToastHost({ children }: { children: ReactNode }) {
  const [text, setText] = useState("");
  const [on, setOn] = useState(false);
  const timer = useRef(0);
  const show = useCallback((s: string) => {
    setText(s);
    setOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), 2400);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={`lx-toast${on ? " is-on" : ""}`} role="status" aria-live="polite">{on ? text : ""}</div>
    </ToastCtx.Provider>
  );
}
