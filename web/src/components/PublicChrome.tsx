/**
 * What the two public pages share (Landing.tsx at "/", DownloadPage.tsx at /telecharger): the "S" mark, the floating
 * navigation bar, the footer with its large wordmark, the scroll reveals and the pointer light of the cards.
 * Styles: styles/public.css. Every motion has a calm fallback: under prefers-reduced-motion (or without
 * IntersectionObserver) everything is shown at once and nothing follows the pointer.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { BRAND } from "../brand";
import { LOCALES, useLocale, useT, type Locale } from "../i18n";
import { Icon } from "./Icon";
import "../styles/public.css";

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sections rise into view as they scroll in (at once under reduced motion or without IntersectionObserver). */
export function useReveal(): void {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".ln-reveal:not(.is-in)")];
    if (!("IntersectionObserver" in window) || reducedMotion()) { for (const e of els) e.classList.add("is-in"); return; }
    const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }, { rootMargin: "0px 0px -8% 0px" });
    for (const e of els) io.observe(e);
    // Whatever the observer saw, every card is in its place after a few seconds (and before printing).
    const settle = () => { for (const e of els) e.classList.add("is-in"); io.disconnect(); };
    const timer = window.setTimeout(settle, 2500);
    window.addEventListener("beforeprint", settle);
    return () => { io.disconnect(); window.clearTimeout(timer); window.removeEventListener("beforeprint", settle); };
  });
}

/** A soft light under the pointer on the cards marked `.pub-glow` (CSS variables only; none on touch or reduced motion). */
export function useSpotlight(): void {
  useEffect(() => {
    if (reducedMotion() || !window.matchMedia("(hover: hover)").matches) return;
    const move = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest?.<HTMLElement>(".pub-glow");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);
}

/** True once the page has scrolled a little: the bar becomes more solid. */
function useScrolled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = () => setOn(window.scrollY > 12);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  return on;
}

/** The app icon's "S" mark (web/public/icon.svg). */
export function BrandMark({ size }: { size: number }) {
  const gid = `pub-mark${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="ln-mark">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d5bff" />
          <stop offset="1" stopColor="#3ee6a0" />
        </linearGradient>
      </defs>
      <rect x="24" y="24" width="464" height="464" rx="132" fill={`url(#${gid})`} />
      <path fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </svg>
  );
}

interface NavProps {
  /** Section links (the landing page); none on /telecharger. */
  links?: ReactNode;
  onLocale: (l: Locale) => void;
  signIn: ReactNode;
  cta: ReactNode;
  /** The phone drawer's two buttons. */
  drawerActions?: ReactNode;
}

/** The floating bar: mark, section links, language, sign in, the main button; a drawer on phones. */
export function PublicNav({ links, onLocale, signIn, cta, drawerActions }: NavProps) {
  const t = useT();
  const loc = useLocale();
  const [menu, setMenu] = useState(false);
  const scrolled = useScrolled();
  return (
    <header className={`pub-nav ${scrolled ? "is-scrolled" : ""} ${menu ? "is-open" : ""}`}>
      <div className="pub-nav-in">
        <a className="pub-brand" href="/" aria-label={BRAND}><BrandMark size={28} /><span>{BRAND}</span></a>
        {links && <nav className="pub-nav-links" aria-label={t("lp.menu")}>{links}</nav>}
        <div className="pub-nav-end">
          <label className="pub-lang">
            <span className="sr-only">{t("lp.language")}</span>
            <Icon name="globe" size={15} />
            <select value={loc} onChange={(e) => onLocale(e.target.value as Locale)} aria-label={t("lp.language")}>
              {LOCALES.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>)}
            </select>
          </label>
          <span className="pub-signin">{signIn}</span>
          {cta}
          {(links || drawerActions) && (
            <button type="button" className="pub-burger" aria-expanded={menu} aria-label={t("lp.menu")} onClick={() => setMenu((v) => !v)}><Icon name={menu ? "close" : "menu"} size={18} /></button>
          )}
        </div>
      </div>
      {menu && (
        <nav className="pub-drawer" aria-label={t("lp.menu")} onClick={(e) => { if ((e.target as Element).closest("a")) setMenu(false); }}>
          {links}
          <label className="pub-lang is-drawer">
            <Icon name="globe" size={15} />
            <select value={loc} onChange={(e) => onLocale(e.target.value as Locale)} aria-label={t("lp.language")}>
              {LOCALES.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>)}
            </select>
          </label>
          {drawerActions && <div className="pub-drawer-actions">{drawerActions}</div>}
        </nav>
      )}
    </header>
  );
}

/** The footer: the promise, the links, and the name in large letters. */
export function PublicFoot({ links, note }: { links: ReactNode; note?: ReactNode }) {
  const t = useT();
  return (
    <footer className="pub-foot">
      <div className="pub-foot-in">
        <div className="pub-foot-top">
          <div className="pub-foot-brand">
            <span className="pub-brand"><BrandMark size={26} /><span>{BRAND}</span></span>
            <p>{t("lp.foot.tag")}</p>
            {note}
          </div>
          <nav className="pub-foot-links" aria-label={t("lp.links")}>{links}</nav>
        </div>
        <p className="pub-foot-word" aria-hidden="true">{BRAND}</p>
      </div>
    </footer>
  );
}

/** The heading of a section: a small label, the title in display type, an optional lead. */
export function SectionHead({ id, kicker, title, sub, center = true }: { id: string; kicker: string; title: string; sub?: string; center?: boolean }) {
  return (
    <header className={`pub-head ln-reveal ${center ? "is-center" : ""}`}>
      <p className="pub-kicker">{kicker}</p>
      <h2 id={id} className="pub-h2">{title}</h2>
      {sub && <p className="pub-lead">{sub}</p>}
    </header>
  );
}
