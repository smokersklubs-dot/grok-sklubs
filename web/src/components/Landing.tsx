/**
 * The public landing page (OPEN_SIGNUP=1, server publicsignup.ts): what a signed-out visitor sees at "/" on a server open
 * to sign-ups. Loaded lazily (App.tsx), so the app's own bundle does not carry its code (texts in i18n, "ln.*" / "lp.*").
 *
 * A launch page: the promise and the film in the hero (LandingFilm.tsx, made in code: web/src/dev/promo/), then what the
 * bots do with real screenshots of the app (scripts/promo/shots.mjs, sample data, said so), the free start and its
 * limits, the characters (Character.tsx), safety, the downloads (LandingDownloads.tsx, from GET /api/downloads), the
 * plans (GET /api/public/landing), questions. Nothing is invented: no number, logo or testimonial is made up.
 * French first; light and dark; 390 px first; nothing heavy (no library, the video loads on click).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api";
import { LOCALES, euros, tn, useLocale, useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { HostedPlan, TeamFileLook } from "../types";
import { Icon, type IconName } from "./Icon";
import { useDownloads, visitorOs } from "./LandingApps";
import { LandingDownloads } from "./LandingDownloads";
import { LandingFilm } from "./LandingFilm";
import { AskCard, Bot, FALLBACK, type DeskBot } from "./LandingVisuals";
import type { CharacterState } from "./Character";
import "../styles/landing.css";
import "../styles/launch.css";

export interface LandingTemplate { id: string; title: string; description: string; icon: string; category: string; bots: { name: string; role: string; look: TeamFileLook }[] }
export interface LandingData {
  templates: LandingTemplate[];
  hosted: { plans: HostedPlan[]; credits?: { packs: { id: string; amountEur: number }[]; payments: boolean; forSale?: boolean }; trialDays: number; freeComputers: "pool" | "personal" | "none"; links: { pricing: string; terms: string; legal: string; privacy: string } } | null;
  verification: boolean;
  turnstile: boolean;
}
type OnAuth = (mode: "login" | "signup", opts?: { plan?: string }) => void;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Real screenshots of the app (dev gallery, sample data), one per theme. */
const SHOTS: { id: string; w: number; h: number; title: Key; text: Key; icon: IconName }[] = [
  { id: "chat", w: 1600, h: 1000, title: "ln.f.chat.t", text: "ln.f.chat", icon: "chat" },
  { id: "command", w: 1600, h: 1052, title: "ln.f.team.t", text: "ln.f.team", icon: "users" },
  { id: "board", w: 1600, h: 1044, title: "ln.f.board.t", text: "ln.f.board", icon: "tasks" },
  { id: "routine", w: 1600, h: 832, title: "ln.f.routine.t", text: "ln.f.routine", icon: "clock" },
  { id: "meeting", w: 960, h: 1280, title: "ln.f.meet.t", text: "ln.f.meet", icon: "calendar" },
  { id: "today", w: 1600, h: 996, title: "ln.f.today.t", text: "ln.f.today", icon: "sun" },
];
const CAPS: { icon: IconName; title: Key; text: Key }[] = [
  { icon: "monitor", title: "ln.cap.pcT", text: "ln.cap.pc" },
  { icon: "globe", title: "ln.cap.webT", text: "ln.cap.web" },
  { icon: "file", title: "ln.cap.buildT", text: "ln.cap.build" },
  { icon: "phone", title: "ln.cap.callT", text: "ln.cap.call" },
  { icon: "clock", title: "ln.cap.routineT", text: "ln.cap.routine" },
  { icon: "brain", title: "ln.cap.memoryT", text: "ln.cap.memory" },
];
const FREE: { icon: IconName; title: Key; text: Key }[] = [
  { icon: "user", title: "ln.free.i1t", text: "ln.free.i1" },
  { icon: "star", title: "ln.free.i2t", text: "ln.free.i2" },
  { icon: "key", title: "ln.free.i3t", text: "ln.free.i3" },
];
const SAFE: { icon: IconName; title: Key; text: Key }[] = [
  { icon: "hand", title: "ln.safe.i1t", text: "ln.safe.i1" },
  { icon: "lock", title: "ln.safe.i2t", text: "ln.safe.i2" },
  { icon: "shield", title: "ln.safe.i3t", text: "ln.safe.i3" },
  { icon: "check", title: "ln.safe.i4t", text: "ln.safe.i4" },
];
const FAQ: [Key, Key][] = [["ln.faq.q1", "ln.faq.a1"], ["ln.faq.q2", "ln.faq.a2"], ["ln.faq.q3", "ln.faq.a3"], ["ln.faq.q4", "ln.faq.a4"], ["lp.faq.q3", "lp.faq.a3"], ["ln.faq.q5", "ln.faq.a5"], ["lp.faq.q7", "lp.faq.a7"], ["lp.faq.q5", "lp.faq.a5"]];
const FAMILIES: { type: "mascot" | "dots" | "muse"; title: Key; text: Key }[] = [
  { type: "mascot", title: "ln.chars.mascot", text: "ln.chars.mascotD" },
  { type: "dots", title: "ln.chars.dots", text: "ln.chars.dotsD" },
  { type: "muse", title: "ln.chars.muse", text: "ln.chars.museD" },
];
const MOODS: { state: CharacterState; label: Key }[] = [
  { state: "listening", label: "ln.state.listening" }, { state: "thinking", label: "lp.state.thinking" }, { state: "working", label: "lp.state.working" },
  { state: "speaking", label: "lp.state.speaking" }, { state: "happy", label: "lp.state.happy" },
];

/** Sections fade in as they scroll into view (at once under reduced motion or without IntersectionObserver). */
function useReveal(): void {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".ln-reveal:not(.is-in)")];
    if (!("IntersectionObserver" in window) || reducedMotion()) { for (const e of els) e.classList.add("is-in"); return; }
    const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }, { rootMargin: "0px 0px -6% 0px" });
    for (const e of els) io.observe(e);
    return () => io.disconnect();
  });
}

/** The app icon's "S" mark (web/public/icon.svg). */
export function BrandMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="ln-mark">
      <rect x="24" y="24" width="464" height="464" rx="132" fill="#e2552d" />
      <path fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </svg>
  );
}

function Section({ id, kicker, title, sub, children, band = false }: { id: string; kicker: string; title: string; sub?: string; children: ReactNode; band?: boolean }) {
  return (
    <section id={id} className={`ln-section ${band ? "is-band" : ""}`} aria-labelledby={`${id}-title`}>
      <div className="ln-in">
        <header className="ln-head ln-reveal">
          <p className="ln-kicker">{kicker}</p>
          <h2 id={`${id}-title`} className="ln-h2">{title}</h2>
          {sub && <p className="ln-lead">{sub}</p>}
        </header>
        {children}
      </div>
    </section>
  );
}

/** A real screenshot of the app, light or dark like the page. */
function Shot({ id, w, h, alt }: { id: string; w: number; h: number; alt: string }) {
  return (
    <span className="ln-shot">
      <img className="ln-shot-light" src={`/promo/shots/${id}-light.webp`} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
      <img className="ln-shot-dark" src={`/promo/shots/${id}-dark.webp`} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
    </span>
  );
}

function PlanCard({ p, loc, onPick }: { p: HostedPlan; loc: string; onPick: () => void }) {
  const t = useT();
  const fr = loc === "fr";
  const free = p.priceEur === 0;
  const lines: string[] = [
    p.kind === "byok" ? t("lp.price.ownKeys") : p.aiBudgetEur > 0 ? t("lp.price.budget", { n: p.aiBudgetEur }) : t("ln.plan.freeModel"),
    p.maxBots === null ? t("ln.plan.botsAny") : tn("lp.price.bots", p.maxBots),
    tn("ln.plan.pcAt", p.maxAwakeComputers ?? 1),
    ...(p.maxRoutines !== null ? [t("lp.price.routines", { n: p.maxRoutines })] : []),
    ...(p.storageGb !== null ? [t("lp.price.storage", { n: p.storageGb })] : []),
  ];
  return (
    <article className={`ln-plan ln-reveal ${free ? "is-free" : ""}`}>
      <div className="ln-plan-top">
        <h3>{fr ? p.nameFr : p.nameEn}</h3>
        {free && <span className="ln-pill is-brand">{t("ln.plan.start")}</span>}
      </div>
      <p className="ln-plan-price"><b>{euros(p.priceEur, loc, p.priceEur % 1 ? 2 : 0)}</b> <span>{t("lp.price.perMonth")}</span></p>
      <p className="ln-plan-desc">{fr ? p.descriptionFr : p.descriptionEn}</p>
      <ul>{lines.map((l) => <li key={l}><Icon name="check" size={15} />{l}</li>)}</ul>
      <button type="button" className={`btn btn-block ${free ? "btn-primary" : ""}`} onClick={onPick}>{t(free ? "lp.price.chooseFree" : "lp.price.choose")}</button>
    </article>
  );
}

export default function Landing({ onAuth }: { onAuth: OnAuth }) {
  const t = useT();
  const loc = useLocale();
  const setLocale = useStore((s) => s.setLocale);
  const [data, setData] = useState<LandingData | null>(null);
  const [menu, setMenu] = useState(false);
  const [mood, setMood] = useState<CharacterState>("listening");
  const downloads = useDownloads();
  const os = useMemo(visitorOs, []);
  useEffect(() => { api<LandingData>("GET", `/public/landing?locale=${loc}`).then(setData, () => setData(null)); }, [loc]);
  useEffect(() => {
    document.title = t("ln.title");
    return () => { document.title = "Sklubot"; };
  }, [t]);
  useReveal();

  const plans = [...(data?.hosted?.plans ?? [])].sort((a, b) => a.priceEur - b.priceEur || a.position - b.position);
  // The characters: the first bot of each real template (the server's gallery), else the built-in four.
  const team: DeskBot[] = useMemo(() => {
    const real = (data?.templates ?? []).filter((tp) => tp.bots[0]).map((tp) => ({ name: tp.bots[0].name, job: tp.title, look: tp.bots[0].look }));
    return real.length >= 4 ? real : FALLBACK.map((b) => ({ name: b.name, job: t(b.job), look: b.look }));
  }, [data, t]);
  const byFamily = (type: string) => team.filter((b) => (b.look.character?.type ?? "mascot") === type);
  const links = data?.hosted?.links ?? ({ privacy: loc === "fr" ? "/confidentialite" : "/privacy" } as Partial<NonNullable<LandingData["hosted"]>["links"]>);
  const go = (id: string) => { setMenu(false); document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); };
  const nav: [string, Key][] = [["what", "ln.nav.what"], ["free", "ln.nav.free"], ["safety", "ln.nav.safety"], ["download", "ln.nav.download"], ...(plans.length ? [["plans", "ln.nav.plans"] as [string, Key]] : []), ["faq", "ln.nav.faq"]];
  const navLinks = nav.map(([id, key]) => <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }}>{t(key)}</a>);
  const online = () => onAuth("login");
  const hero = [team[0], team[1] ?? team[0], team[2] ?? team[0]];

  return (
    <div className="ln">
      <a className="ln-skip" href="#main">{t("lp.skip")}</a>
      <header className={`ln-nav ${menu ? "is-open" : ""}`}>
        <div className="ln-nav-in">
          <a className="ln-brand" href="/" aria-label="Sklubot"><BrandMark size={30} /><span>Sklubot</span></a>
          <nav className="ln-nav-links" aria-label={t("lp.menu")}>{navLinks}</nav>
          <div className="ln-nav-end">
            <label className="ln-lang">
              <span className="sr-only">{t("lp.language")}</span>
              <Icon name="globe" size={15} />
              <select value={loc} onChange={(e) => void setLocale(e.target.value as typeof loc)} aria-label={t("lp.language")}>
                {LOCALES.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-ghost ln-signin" onClick={() => onAuth("login")}>{t("lp.signIn")}</button>
            <button type="button" className="btn btn-primary ln-nav-cta" onClick={() => onAuth("signup")}>{t("ln.cta.start")}</button>
            <button type="button" className="icon-btn ln-burger" aria-expanded={menu} aria-label={t("lp.menu")} onClick={() => setMenu((v) => !v)}><Icon name={menu ? "close" : "menu"} size={18} /></button>
          </div>
        </div>
        {menu && (
          <nav className="ln-drawer" aria-label={t("lp.menu")}>
            {navLinks}
            <div className="ln-drawer-actions">
              <button type="button" className="btn btn-block" onClick={() => onAuth("login")}>{t("lp.signIn")}</button>
              <button type="button" className="btn btn-primary btn-block" onClick={() => onAuth("signup")}>{t("lp.signUpFree")}</button>
            </div>
          </nav>
        )}
      </header>

      <main id="main">
        <section className="ln-hero" aria-labelledby="ln-h1">
          <div className="ln-hero-glow" aria-hidden="true" />
          <div className="ln-hero-copy">
            <p className="ln-badge ln-up"><span className="ln-badge-new">{t("ln.badge.new")}</span>{t("ln.badge")}</p>
            <h1 id="ln-h1" className="ln-h1 ln-up" style={{ animationDelay: "60ms" }}>{t("ln.h1")} <em>{t("ln.h1em")}</em></h1>
            <p className="ln-sub ln-up" style={{ animationDelay: "140ms" }}>{t("ln.sub")}</p>
            <div className="ln-cta ln-up" style={{ animationDelay: "220ms" }}>
              <button type="button" className="btn btn-primary ln-cta-main" onClick={() => onAuth("signup")}>{t("lp.signUpFree")}<span aria-hidden="true">→</span></button>
              <a className="btn ln-cta-alt" href="#download" onClick={(e) => { e.preventDefault(); go("download"); }}><Icon name="download" size={16} />{t("ln.cta.download")}</a>
            </div>
            <p className="ln-hero-note ln-up" style={{ animationDelay: "280ms" }}><Icon name="star" size={14} />{t("ln.hero.note")} <span className="ln-nowrap">{t("lp.hero.haveAccount")} <button type="button" className="link" onClick={() => onAuth("login")}>{t("lp.signIn")}</button></span></p>
          </div>
          <div className="ln-hero-film ln-up" style={{ animationDelay: "320ms" }}>
            <div className="ln-perch" aria-hidden="true">
              <Bot b={hero[0]} size={62} state="happy" />
              <Bot b={hero[1]} size={74} state="listening" />
              <Bot b={hero[2]} size={62} state="thinking" />
            </div>
            <LandingFilm />
          </div>
        </section>

        <Section id="what" kicker={t("ln.what.kicker")} title={t("ln.what.title")} sub={t("ln.what.sub")}>
          <ul className="ln-caps">
            {CAPS.map((c, i) => (
              <li key={c.title} className="ln-cap ln-reveal" style={{ transitionDelay: `${(i % 3) * 50}ms` }}>
                <span className="ln-cap-icon" aria-hidden="true"><Icon name={c.icon} size={18} /></span>
                <div><h3>{t(c.title)}</h3><p>{t(c.text)}</p></div>
              </li>
            ))}
          </ul>
          <div className="ln-features">
            {SHOTS.map((s, i) => (
              <article key={s.id} className={`ln-feature ln-reveal ${i < 2 ? "is-wide" : ""} ${i === 1 ? "is-flip" : ""} ${s.id === "meeting" ? "is-tall" : ""}`}>
                <div className="ln-feature-copy">
                  <span className="ln-feature-icon" aria-hidden="true"><Icon name={s.icon} size={18} /></span>
                  <h3>{t(s.title)}</h3>
                  <p>{t(s.text)}</p>
                </div>
                <div className="ln-feature-art"><Shot id={s.id} w={s.w} h={s.h} alt={t("ln.shotAlt", { what: t(s.title) })} /></div>
              </article>
            ))}
          </div>
          <p className="ln-small ln-center">{t("ln.what.note")}</p>
        </Section>

        <Section id="free" kicker={t("ln.free.kicker")} title={t("ln.free.title")} sub={t("ln.free.sub")} band>
          <div className="ln-free">
            {FREE.map((f, i) => (
              <article key={f.title} className="ln-card ln-reveal" style={{ transitionDelay: `${i * 60}ms` }}>
                <span className="ln-card-icon" aria-hidden="true"><Icon name={f.icon} size={18} /></span>
                <h3>{t(f.title)}</h3>
                <p>{t(f.text)}</p>
              </article>
            ))}
          </div>
          <aside className="ln-honest ln-reveal" aria-labelledby="ln-honest-title">
            <Icon name="info" size={18} />
            <div><h3 id="ln-honest-title">{t("ln.free.limitsT")}</h3><p>{t("ln.free.limits")}</p></div>
          </aside>
          <div className="ln-center ln-reveal"><button type="button" className="btn btn-primary ln-big" onClick={() => onAuth("signup")}>{t("lp.signUpFree")}</button></div>
        </Section>

        <Section id="characters" kicker={t("ln.chars.kicker")} title={t("ln.chars.title")} sub={t("ln.chars.sub")}>
          <div className="ln-moods ln-reveal" role="radiogroup" aria-label={t("ln.chars.moods")}>
            {MOODS.map((m) => <button key={m.state} type="button" role="radio" aria-checked={mood === m.state} className={mood === m.state ? "is-on" : ""} onClick={() => setMood(m.state)}>{t(m.label)}</button>)}
          </div>
          <div className="ln-families">
            {FAMILIES.map((f, i) => {
              const cast = byFamily(f.type).slice(0, 3);
              const shown = cast.length ? cast : team.slice(i, i + 1);
              return (
                <article key={f.type} className="ln-family ln-reveal" style={{ transitionDelay: `${i * 60}ms` }}>
                  <div className="ln-family-cast" aria-hidden="true">{shown.map((b, j) => <Bot key={b.name} b={b} size={j === 0 ? 96 : 70} state={mood} />)}</div>
                  <h3>{t(f.title)}</h3>
                  <p>{t(f.text)}</p>
                  <p className="ln-family-names">{shown.map((b) => b.name).join(" · ")}</p>
                </article>
              );
            })}
          </div>
        </Section>

        <Section id="safety" kicker={t("ln.safe.kicker")} title={t("ln.safe.title")} sub={t("ln.safe.sub")} band>
          <div className="ln-safe">
            <div className="ln-safe-art ln-reveal" role="img" aria-label={t("ln.safe.artLabel")}>
              <span className="ln-pill">{t("lp.example")}</span>
              <div className="ln-safe-bot" aria-hidden="true"><Bot b={team[0]} size={64} state="waiting" /></div>
              <div aria-hidden="true"><AskCard name={team[0].name} /></div>
            </div>
            <ul className="ln-safe-list">
              {SAFE.map((s, i) => (
                <li key={s.title} className="ln-reveal" style={{ transitionDelay: `${i * 60}ms` }}>
                  <span className="ln-card-icon" aria-hidden="true"><Icon name={s.icon} size={18} /></span>
                  <div><h3>{t(s.title)}</h3><p>{t(s.text)}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </Section>

        <Section id="download" kicker={t("ln.dl.kicker")} title={t("ln.dl.title")} sub={t("ln.dl.sub")}>
          <LandingDownloads data={downloads} os={os} onOnline={online} />
        </Section>

        {plans.length > 0 && (
          <Section id="plans" kicker={t("ln.plans.kicker")} title={t("ln.plans.title")} sub={plans.every((p) => (p.maxAwakeComputers ?? 1) <= 1) ? t("ln.plans.sub") : undefined} band>
            <div className="ln-plans">{plans.map((p) => <PlanCard key={p.id} p={p} loc={loc} onPick={() => onAuth("signup", { plan: p.id })} />)}</div>
            {links.pricing && <p className="ln-small ln-center"><a href={links.pricing}>{t("lp.price.all")}</a></p>}
          </Section>
        )}

        <Section id="faq" kicker={t("ln.faq.kicker")} title={t("ln.faq.title")} band={!plans.length}>
          <div className="ln-faq ln-reveal">
            {FAQ.map(([q, a]) => (
              <details key={q} className="ln-faq-item">
                <summary><span>{t(q)}</span><Icon name="plus" size={16} /></summary>
                <p>{t(a)}</p>
              </details>
            ))}
          </div>
        </Section>

        <section className="ln-final" aria-labelledby="ln-final-title">
          <div className="ln-final-card ln-reveal">
            <div className="ln-final-cast" aria-hidden="true">{team.slice(0, 5).map((b, i) => <Bot key={b.name} b={b} size={i === 2 ? 72 : 56} state="happy" />)}</div>
            <h2 id="ln-final-title" className="ln-h2">{t("ln.final.title")}</h2>
            <p className="ln-lead">{t("ln.final.sub")}</p>
            <div className="ln-cta is-center">
              <button type="button" className="btn btn-primary ln-cta-main" onClick={() => onAuth("signup")}>{t("lp.signUpFree")}<span aria-hidden="true">→</span></button>
              <button type="button" className="btn ln-cta-alt" onClick={online}><Icon name="globe" size={16} />{t("lp.dl.online")}</button>
            </div>
          </div>
        </section>
      </main>

      <footer className="ln-foot">
        <div className="ln-foot-in">
          <div className="ln-foot-brand">
            <span className="ln-brand"><BrandMark size={26} /><span>Sklubot</span></span>
            <p>{t("lp.foot.tag")}</p>
            <p className="ln-small">{t("ln.foot.indep")}</p>
          </div>
          <nav className="ln-foot-links" aria-label={t("lp.links")}>
            {links.pricing && <a href={links.pricing}>{t("lp.foot.pricing")}</a>}
            <a href="/telecharger">{t("lp.foot.apps")}</a>
            {links.terms && <a href={links.terms}>{t("lp.foot.terms")}</a>}
            {links.legal && <a href={links.legal}>{t("lp.foot.legal")}</a>}
            <a href={links.privacy ?? "/confidentialite"}>{t("lp.foot.privacy")}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
