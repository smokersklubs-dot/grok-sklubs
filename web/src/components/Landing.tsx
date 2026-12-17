/**
 * The public landing page (OPEN_SIGNUP=1, server publicsignup.ts): what a signed-out visitor sees at "/" on a server open
 * to sign-ups. Loaded lazily (App.tsx), so the app's own bundle does not carry its code (texts in i18n, "ln.*" / "lp.*").
 *
 * A launch page: the promise over a living network of our characters (HeroNetwork.tsx, decorative, loaded after the
 * first paint; a calm frame under reduced motion), « Sklubot au travail » (LandingWork.tsx, a scroll-driven demo of the
 * app), then the team at work
 * and the film (LandingStage.tsx, the film made in code: web/src/dev/promo/), the band of what they can do, real facts, then what the bots do with real screenshots of the app
 * in a bento grid (scripts/promo/shots.mjs, sample data, said so), the free start and its limits, the characters on a
 * dark stage (Character.tsx), the pépites, safety, the downloads (LandingDownloads.tsx, from GET /api/downloads), the plans
 * (GET /api/public/landing), questions. Nothing is invented: no number, logo or testimonial is made up.
 * Look and motion: styles/public.css (shared with /telecharger) and styles/launch.css; the display font is Bricolage
 * Grotesque (SIL OFL 1.1, self-hosted in web/public/fonts). Light and dark; 360 px first; every motion has a calm
 * fallback under prefers-reduced-motion; nothing heavy (no library, the video loads on click).
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { isFreeOffer, planComputer, type FreeComputerMode } from "../../../server/src/clientshared/publicPlans";
import { api } from "../api";
import { euros, tn, useLocale, useT, type Key } from "../i18n";
import { forceDarkTheme, useStore } from "../store";
import type { HostedPlan, TeamFileLook } from "../types";
import { DEFAULT_CHARACTER } from "../types";
import { Icon, type IconName } from "./Icon";
import { DL_LABEL, mbOf, pickFile, useDownloads, visitorOs } from "./LandingApps";
import { desktopApp } from "../lib/desktop";
import { LandingDownloads } from "./LandingDownloads";
import { LandingLive } from "./LandingLive";
import { LandingPowers } from "./LandingPowers";
import { LandingSignature } from "./LandingSignature";
import { LandingWork } from "./LandingWork";
import { Facts, HeroStage, Marquee } from "./LandingStage";
import { AskCard, Bot, FALLBACK, type DeskBot } from "./LandingVisuals";
import { PromoArt } from "./PromoArt";
import { PublicFoot, PublicNav, SectionHead, reducedMotion, useReveal, useSpotlight } from "./PublicChrome";
import type { CharacterState } from "./Character";
import "../styles/landing.css";
import "../styles/launch.css";

export { BrandMark } from "./PublicChrome";
export interface LandingTemplate { id: string; title: string; description: string; icon: string; category: string; bots: { name: string; role: string; look: TeamFileLook }[] }
export interface LandingData {
  templates: LandingTemplate[];
  hosted: { plans: HostedPlan[]; credits?: { packs: { id: string; amountEur: number }[]; payments: boolean; forSale?: boolean }; trialDays: number; freeComputers: FreeComputerMode; links: { pricing: string; terms: string; legal: string; privacy: string } } | null;
  verification: boolean;
  turnstile: boolean;
}
type OnAuth = (mode: "login" | "signup", opts?: { plan?: string }) => void;

/** Real screenshots of the app (dev gallery, sample data), one per theme; `span` = its place in the bento grid. */
const SHOTS: { id: string; w: number; h: number; title: Key; text: Key; icon: IconName; span: string }[] = [
  { id: "chat", w: 1600, h: 1000, title: "ln.f.chat.t", text: "ln.f.chat", icon: "chat", span: "is-a" },
  { id: "command", w: 1600, h: 1052, title: "ln.f.team.t", text: "ln.f.team", icon: "users", span: "is-b" },
  { id: "meeting", w: 960, h: 1280, title: "ln.f.meet.t", text: "ln.f.meet", icon: "calendar", span: "is-c" },
  { id: "board", w: 1600, h: 1044, title: "ln.f.board.t", text: "ln.f.board", icon: "tasks", span: "is-d" },
  { id: "routine", w: 1600, h: 832, title: "ln.f.routine.t", text: "ln.f.routine", icon: "clock", span: "is-e" },
  { id: "today", w: 1600, h: 996, title: "ln.f.today.t", text: "ln.f.today", icon: "sun", span: "is-f" },
];
const CAPS: { icon: IconName; title: Key; text: Key }[] = [
  { icon: "monitor", title: "ln.cap.pcT", text: "ln.cap.pc" },
  { icon: "globe", title: "ln.cap.webT", text: "ln.cap.web" },
  { icon: "file", title: "ln.cap.buildT", text: "ln.cap.build" },
  { icon: "phone", title: "ln.cap.callT", text: "ln.cap.call" },
  { icon: "clock", title: "ln.cap.routineT", text: "ln.cap.routine" },
  { icon: "brain", title: "ln.cap.memoryT", text: "ln.cap.memory" },
];
const FREE: { title: Key; text: Key }[] = [
  { title: "ln.free.i1t", text: "ln.free.i1" },
  { title: "ln.free.i2t", text: "ln.free.i2" },
  { title: "ln.free.i3t", text: "ln.free.i3" },
];
const SAFE: { icon: IconName; title: Key; text: Key }[] = [
  { icon: "hand", title: "ln.safe.i1t", text: "ln.safe.i1" },
  { icon: "lock", title: "ln.safe.i2t", text: "ln.safe.i2" },
  { icon: "shield", title: "ln.safe.i3t", text: "ln.safe.i3" },
  { icon: "check", title: "ln.safe.i4t", text: "ln.safe.i4" },
];
const FAQ: [Key, Key][] = [["ln.faq.q1", "ln.faq.a1"], ["ln.faq.q2", "ln.faq.a2"], ["ln.faq.q3", "ln.faq.a3"], ["ln.faq.q4", "ln.faq.a4"], ["lp.faq.q3", "lp.faq.a3"], ["ln.faq.q5", "ln.faq.a5"], ["lp.faq.q7", "lp.faq.a7"], ["lp.faq.q5", "lp.faq.a5"]];
const FAMILIES: { type: "companion" | "mascot" | "dots" | "muse"; title: Key; text: Key }[] = [
  { type: "companion", title: "ln.chars.companion", text: "ln.chars.companionD" },
  { type: "mascot", title: "ln.chars.mascot", text: "ln.chars.mascotD" },
  { type: "dots", title: "ln.chars.dots", text: "ln.chars.dotsD" },
  { type: "muse", title: "ln.chars.muse", text: "ln.chars.museD" },
];
const MOODS: { state: CharacterState; label: Key }[] = [
  { state: "listening", label: "ln.state.listening" }, { state: "thinking", label: "lp.state.thinking" }, { state: "working", label: "lp.state.working" },
  { state: "speaking", label: "lp.state.speaking" }, { state: "happy", label: "lp.state.happy" },
];

/** A real screenshot of the app, light or dark like the page. */
function Shot({ id, w, h, alt }: { id: string; w: number; h: number; alt: string }) {
  return (
    <span className="ln-shot">
      <img className="ln-shot-light" src={`/promo/shots/${id}-light.webp`} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
      <img className="ln-shot-dark" src={`/promo/shots/${id}-dark.webp`} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
    </span>
  );
}

/** The hero's title, word by word (each word rises in turn; the whole title at once under reduced motion). */
function RiseWords({ text, from = 0 }: { text: string; from?: number }) {
  return <>{text.split(/(\s+)/).map((w, i) => (/^\s+$/.test(w) ? w : <span key={i} className="ln-word" style={{ "--w": from + i / 2 } as React.CSSProperties}>{w}</span>))}</>;
}

function PlanCard({ p, freeComputers, loc, onPick, index }: { p: HostedPlan; freeComputers: FreeComputerMode; loc: string; onPick: () => void; index: number }) {
  const t = useT();
  const fr = loc === "fr";
  const free = isFreeOffer(p);
  const pc = planComputer(p, freeComputers);
  const lines: string[] = [
    p.kind === "byok" ? t("lp.price.ownKeys") : p.aiBudgetEur > 0 ? t("lp.price.budget", { n: p.aiBudgetEur }) : t("ln.plan.freeModel"),
    p.maxBots === null ? t("ln.plan.botsAny") : tn("lp.price.bots", p.maxBots),
    pc === "none" ? t("lp.price.pcNone") : pc === "pool" ? t("lp.price.pcPool") : tn("ln.plan.pcAt", pc),
    ...(p.maxRoutines !== null ? [t("lp.price.routines", { n: p.maxRoutines })] : []),
    ...(p.storageGb !== null ? [t("lp.price.storage", { n: p.storageGb })] : []),
    ...(p.sharedAgents ? [t("lp.price.shared")] : []),
    ...(p.meetings ? [t("lp.price.meetings")] : []),
  ];
  return (
    <article className={`ln-plan pub-glow ln-reveal ${free ? "is-free" : ""}`} style={{ "--d": index } as React.CSSProperties}>
      <div className="ln-plan-top">
        <h3>{fr ? p.nameFr : p.nameEn}</h3>
        {free && <span className="pub-pill is-brand">{t("ln.plan.start")}</span>}
      </div>
      <p className="ln-plan-price"><b>{euros(p.priceEur, loc, p.priceEur % 1 ? 2 : 0)}</b> <span>{t("lp.price.perMonth")}</span></p>
      <p className="ln-plan-desc">{fr ? p.descriptionFr : p.descriptionEn}</p>
      <ul>{lines.map((l) => <li key={l}><Icon name="check" size={15} />{l}</li>)}</ul>
      <button type="button" className={`pub-btn is-block ${free ? "is-primary" : "is-ghost"}`} onClick={onPick}>{t(free ? "lp.price.chooseFree" : "lp.price.choose")}</button>
    </article>
  );
}

/** The hero's living network: its own chunk, fetched once the page has painted (never delays the first paint). */
const HeroNetwork = lazy(() => import("./HeroNetwork"));

function useAfterPaint(): boolean {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) { const id = w.requestIdleCallback(() => setGo(true), { timeout: 900 }); return () => w.cancelIdleCallback?.(id); }
    const id = window.setTimeout(() => setGo(true), 200);
    return () => window.clearTimeout(id);
  }, []);
  return go;
}

export default function Landing({ onAuth }: { onAuth: OnAuth }) {
  const t = useT();
  const loc = useLocale();
  const setLocale = useStore((s) => s.setLocale);
  const [data, setData] = useState<LandingData | null>(null);
  const [mood, setMood] = useState<CharacterState>("listening");
  const heroNet = useAfterPaint();
  const heroTop = useRef<HTMLDivElement>(null);
  const downloads = useDownloads();
  const os = useMemo(visitorOs, []);
  useEffect(() => { api<LandingData>("GET", `/public/landing?locale=${loc}`).then(setData, () => setData(null)); }, [loc]);
  // One look for the whole page, dark from top to bottom (the owner's choice); the app's own theme comes back on leaving.
  useEffect(() => { forceDarkTheme(true); return () => forceDarkTheme(false); }, []);
  useEffect(() => {
    document.title = t("ln.title");
    return () => { document.title = "Sklubot"; };
  }, [t]);
  useReveal();
  useSpotlight();

  const plans = [...(data?.hosted?.plans ?? [])].sort((a, b) => a.priceEur - b.priceEur || a.position - b.position);
  const freeComputers = data?.hosted?.freeComputers ?? "none";
  const freePlan = plans.find(isFreeOffer);
  const canStartFree = !!freePlan || data?.hosted === null;
  const personal = data?.hosted === null || (plans.length > 0 && plans.every((p) => planComputer(p, freeComputers) === 1));
  // The characters: the first bot of each real template (the server's gallery), else the built-in four.
  const team: DeskBot[] = useMemo(() => {
    const real = (data?.templates ?? []).filter((tp) => tp.bots[0]).map((tp) => ({ name: tp.bots[0].name, job: tp.title, look: tp.bots[0].look }));
    return real.length >= 4 ? real : FALLBACK.map((b) => ({ name: b.name, job: t(b.job), look: b.look }));
  }, [data, t]);
  // The hero's five: a mix of families, so the three kinds of characters show at once.
  const heroTeam = useMemo(() => {
    const pick = (type: string) => team.filter((b) => (b.look.character?.type ?? "mascot") === type);
    const m = pick("mascot"), d = pick("dots"), u = pick("muse");
    const order = [m[0], u[0], m[1], d[0], m[2] ?? u[1]].filter(Boolean) as DeskBot[];
    return order.length >= 3 ? order : team;
  }, [team]);
  const byFamily = (type: string) => team.filter((b) => (b.look.character?.type ?? "companion") === type);
  const links = data?.hosted?.links ?? ({ privacy: loc === "fr" ? "/confidentialite" : "/privacy" } as Partial<NonNullable<LandingData["hosted"]>["links"]>);
  const go = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); };
  const nav: [string, Key][] = [["what", "ln.nav.what"], ["free", "ln.nav.free"], ["safety", "ln.nav.safety"], ["download", "ln.nav.download"], ...(plans.length ? [["plans", "ln.nav.plans"] as [string, Key]] : []), ["faq", "ln.nav.faq"]];
  const navLinks = nav.filter(([id]) => id !== "free" || canStartFree).map(([id, key]) => <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }}>{t(key)}</a>);
  const online = () => onAuth("login");
  const heroFile = desktopApp() ? null : pickFile(downloads ?? null, os);
  const heroLabel = os ? DL_LABEL[os] : undefined;
  // A "free" CTA must not silently forward to a different, operator-selected default.
  const signup = () => onAuth("signup", { plan: freePlan?.id });
  const signupLabel = t(canStartFree ? "lp.signUpFree" : "lp.signUp");
  const arrowCta = (label: string) => <button type="button" className="pub-btn is-primary is-lg" onClick={signup}><span>{label}</span><span className="pub-btn-arrow" aria-hidden="true">→</span></button>;

  return (
    <div className="pub ln">
      <a className="pub-skip" href="#main">{t("lp.skip")}</a>
      <PublicNav
        links={<>{navLinks}</>}
        onLocale={(l) => void setLocale(l)}
        signIn={<button type="button" className="pub-link-btn" onClick={() => onAuth("login")}>{t("lp.signIn")}</button>}
        cta={<button type="button" className="pub-btn is-primary is-sm" onClick={signup}>{t("ln.cta.start")}</button>}
        drawerActions={<>
          <button type="button" className="pub-btn is-ghost is-block" onClick={() => onAuth("login")}>{t("lp.signIn")}</button>
          <button type="button" className="pub-btn is-primary is-block" onClick={signup}>{signupLabel}</button>
        </>}
      />

      <main id="main">
        <section className="ln-hero is-media is-net" aria-labelledby="ln-h1">
          <div className="ln-hero-top is-net" ref={heroTop}>
          <div className="ln-net" aria-hidden="true">
            {heroNet && <Suspense fallback={null}><HeroNetwork host={heroTop} /></Suspense>}
            <div className="ln-net-veil" />
          </div>
          <div className="ln-hero-copy">
            <p className="pub-badge ln-up"><span className="pub-badge-new">{t("ln.badge.new")}</span>{t("ln.badge")}</p>
            <h1 id="ln-h1" className="ln-h1"><RiseWords text={t("ln.h1")} /> <em><RiseWords text={t("ln.h1em")} from={4} /></em></h1>
            <p className="ln-sub ln-up" style={{ "--d": 5 } as React.CSSProperties}>{t(personal ? "ln.lead" : "lp.faq.a1")}</p>
            <div className="ln-cta ln-up" style={{ "--d": 6 } as React.CSSProperties}>
              {arrowCta(signupLabel)}
              {heroFile && heroLabel
                // The visitor's own system, straight from this server's list (« Télécharger pour Windows »); else the section.
                ? <a className="pub-btn is-ghost is-lg" href={heroFile.url} download={heroFile.name} title={t("lp.dl.meta", { v: heroFile.version, mb: mbOf(heroFile.size) })}><Icon name="download" size={17} />{t(heroLabel)}</a>
                : <a className="pub-btn is-ghost is-lg" href="#download" onClick={(e) => { e.preventDefault(); go("download"); }}><Icon name="download" size={17} />{t("ln.cta.download")}</a>}
            </div>
            {canStartFree && <ul className="ln-trust ln-up" style={{ "--d": 7 } as React.CSSProperties}>
              {(["ln.trust.free", "ln.trust.card", "ln.trust.model"] as Key[]).map((k) => <li key={k}><Icon name="check" size={14} />{t(k)}</li>)}
            </ul>}
            <p className="ln-hero-note ln-up" style={{ "--d": 8 } as React.CSSProperties}>{t("lp.hero.haveAccount")} <button type="button" className="pub-link-btn is-inline" onClick={() => onAuth("login")}>{t("lp.signIn")}</button></p>
          </div>
          </div>
        </section>

        {/* The app itself, right under the promise (the owner's order): the demo window comes before the film. */}
        <LandingWork />

        <div className="ln-hero-film">
          <div className="ln-hero-stage ln-reveal">
            <HeroStage team={heroTeam} />
          </div>
        </div>

        <LandingPowers team={team} personal={personal} />
        <LandingSignature canStartFree={canStartFree} templates={data?.templates ?? []} onStart={signup} />

        <Marquee personal={personal} />

        <LandingLive />

        <section className="ln-section is-facts" aria-label={t("ln.facts.label")}>
          <div className="pub-in"><Facts canStartFree={canStartFree} /></div>
        </section>

        <section id="what" className="ln-section" aria-labelledby="what-title">
          <div className="pub-in">
            <SectionHead id="what-title" kicker={t("ln.what.kicker")} title={t("ln.what.title")} sub={t(personal ? "ln.what.sub" : "lp.what.sub")} />
            <div className="ln-bento">
              {SHOTS.map((s, i) => (
                <article key={s.id} className={`ln-tile pub-glow ln-reveal ${s.span}`} style={{ "--d": i % 3 } as React.CSSProperties}>
                  <div className="ln-tile-copy">
                    <span className="pub-icon" aria-hidden="true"><Icon name={s.icon} size={18} /></span>
                    <h3>{t(s.title)}</h3>
                    <p>{t(s.text)}</p>
                  </div>
                  <div className="ln-tile-art"><Shot id={s.id} w={s.w} h={s.h} alt={t("ln.shotAlt", { what: t(s.title) })} /></div>
                </article>
              ))}
            </div>
            <p className="pub-small is-center">{t("ln.what.note")}</p>
            <h3 className="ln-caps-title ln-reveal">{t("ln.what.more")}</h3>
            <ul className="ln-caps">
              {CAPS.map((c, i) => (
                <li key={c.title} className="ln-cap ln-reveal" style={{ "--d": i % 3 } as React.CSSProperties}>
                  <span className="pub-icon" aria-hidden="true"><Icon name={c.icon} size={18} /></span>
                  <div><h4>{t(!personal && c.title === "ln.cap.pcT" ? "agents.computer" : c.title)}</h4><p>{t(c.text)}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {canStartFree && <section id="free" className="ln-section is-free" aria-labelledby="free-title">
          <div className="pub-in">
            <SectionHead id="free-title" kicker={t("ln.free.kicker")} title={t("ln.free.title")} sub={t("ln.free.sub")} />
            <ol className="ln-free">
              {FREE.map((f, i) => (
                <li key={f.title} className="ln-step pub-glow ln-reveal" style={{ "--d": i } as React.CSSProperties}>
                  <span className="ln-step-n" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                  <h3>{t(f.title)}</h3>
                  <p>{t(f.text)}</p>
                </li>
              ))}
            </ol>
            <aside className="ln-honest ln-reveal" aria-labelledby="ln-honest-title">
              <Icon name="info" size={18} />
              <div><h3 id="ln-honest-title">{t("ln.free.limitsT")}</h3><p>{t("ln.free.limits")}</p></div>
            </aside>
            <div className="ln-center ln-reveal">{arrowCta(signupLabel)}</div>
          </div>
        </section>}

        <section id="pepite" className="ln-section is-pepite" aria-labelledby="pep-title">
          <div className="pub-in ln-pep">
            <div className="ln-pep-copy">
              <SectionHead id="pep-title" kicker={t("ln.pep.kicker")} title={t("ln.pep.title")} sub={t("ln.pep.sub")} center={false} />
              <ul className="ln-pep-list">
                {(["ln.pep.i1", "ln.pep.i2", "ln.pep.i3"] as Key[]).map((k, i) => <li key={k} className="ln-reveal" style={{ "--d": i } as React.CSSProperties}><Icon name="check" size={16} />{t(k)}</li>)}
              </ul>
            </div>
            <PromoArt art="pepite" className="ln-pep-art ln-reveal" sizes="(min-width: 900px) 460px, calc(100vw - 32px)" alt={t("promo.alt.pepite")} />
          </div>
        </section>

        <section id="characters" className="ln-section ln-scene" aria-labelledby="chars-title">
          <div className="ln-scene-light" aria-hidden="true" />
          <div className="pub-in">
            <SectionHead id="chars-title" kicker={t("ln.chars.kicker")} title={t("ln.chars.title")} sub={t("ln.chars.sub")} />
            <div className="ln-moods ln-reveal" role="radiogroup" aria-label={t("ln.chars.moods")}>
              {MOODS.map((m) => <button key={m.state} type="button" role="radio" aria-checked={mood === m.state} className={mood === m.state ? "is-on" : ""} onClick={() => setMood(m.state)}>{t(m.label)}</button>)}
            </div>
            <PromoArt art="galerie" className="ln-gallery ln-reveal" sizes="(min-width: 1200px) 1100px, calc(100vw - 32px)" alt={t("promo.alt.galerie")} />
            <div className="ln-families">
              {FAMILIES.map((f, i) => {
                const cast = byFamily(f.type).slice(0, 3);
                // « Compagnons »: the templates wear companions; a classic family shows one of the team in its style.
                const shown = cast.length ? cast : team.slice(i, i + 1).map((b) => ({ ...b, look: { ...b.look, character: { ...(b.look.character ?? DEFAULT_CHARACTER), type: f.type } } }));
                return (
                  <article key={f.type} className="ln-family pub-glow ln-reveal" style={{ "--d": i } as React.CSSProperties}>
                    <div className="ln-family-cast" aria-hidden="true">{shown.map((b, j) => <Bot key={b.name} b={b} size={j === 0 ? (shown.length > 2 ? 92 : 108) : shown.length > 2 ? 60 : 76} state={mood} interactive={j === 0} />)}</div>
                    <h3>{t(f.title)}</h3>
                    <p>{t(f.text)}</p>
                    <p className="ln-family-names">{shown.map((b) => b.name).join(" · ")}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="safety" className="ln-section" aria-labelledby="safety-title">
          <div className="pub-in ln-safe">
            <div className="ln-safe-copy">
              <SectionHead id="safety-title" kicker={t("ln.safe.kicker")} title={t("ln.safe.title")} sub={t("ln.safe.sub")} center={false} />
              <ul className="ln-safe-list">
                {SAFE.map((s, i) => (
                  <li key={s.title} className="ln-reveal" style={{ "--d": i } as React.CSSProperties}>
                    <span className="pub-icon" aria-hidden="true"><Icon name={s.icon} size={18} /></span>
                    <div><h3>{t(s.title)}</h3><p>{t(s.text)}</p></div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="ln-safe-art ln-reveal" role="img" aria-label={t("ln.safe.artLabel")}>
              <span className="pub-pill">{t("lp.example")}</span>
              <div className="ln-safe-bot" aria-hidden="true"><Bot b={team[0]} size={84} state="waiting" /></div>
              <div className="ln-safe-card" aria-hidden="true"><AskCard name={team[0].name} /></div>
            </div>
          </div>
        </section>

        <section id="download" className="ln-section is-tint" aria-labelledby="download-title">
          <div className="pub-in">
            <SectionHead id="download-title" kicker={t("ln.dl.kicker")} title={t("ln.dl.title")} sub={t("ln.dl.sub")} />
            <LandingDownloads data={downloads} os={os} onOnline={online} />
          </div>
        </section>

        {plans.length > 0 && (
          <section id="plans" className="ln-section" aria-labelledby="plans-title">
            <div className="pub-in">
              <SectionHead id="plans-title" kicker={t("ln.plans.kicker")} title={t("ln.plans.title")} sub={t(personal ? "ln.plans.sub" : "lp.price.sub")} />
              <div className="ln-plans">{plans.map((p, i) => <PlanCard key={p.id} p={p} freeComputers={freeComputers} loc={loc} index={i} onPick={() => onAuth("signup", { plan: p.id })} />)}</div>
              {links.pricing && <p className="pub-small is-center"><a href={links.pricing}>{t("lp.price.all")}</a></p>}
            </div>
          </section>
        )}

        <section id="faq" className={`ln-section ${plans.length ? "is-tint" : ""}`} aria-labelledby="faq-title">
          <div className="pub-in ln-faq-wrap">
            <SectionHead id="faq-title" kicker={t("ln.faq.kicker")} title={t("ln.faq.title")} center={false} />
            <div className="ln-faq ln-reveal">
              {FAQ.filter(([q]) => q !== "ln.faq.q2" || canStartFree).map(([q, a]) => (
                <details key={q} className="ln-faq-item">
                  <summary><span>{t(q)}</span><span className="ln-faq-plus" aria-hidden="true"><Icon name="plus" size={16} /></span></summary>
                  <p>{t(!personal && a === "ln.faq.a1" ? "lp.faq.a1" : !personal && a === "ln.faq.a4" ? "lp.f.pc" : a)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="ln-final" aria-labelledby="ln-final-title">
          <div className="ln-final-card ln-reveal">
            <div className="ln-final-glow" aria-hidden="true" />
            <div className="ln-final-cast" aria-hidden="true">{team.slice(0, 5).map((b, i) => <Bot key={b.name} b={b} size={i === 2 ? 84 : 62} state="happy" />)}</div>
            <h2 id="ln-final-title" className="ln-final-h">{t("ln.final.title")}</h2>
            {canStartFree && <p className="ln-final-sub">{t("ln.final.sub")}</p>}
            <div className="ln-cta is-center">
              {arrowCta(signupLabel)}
              <button type="button" className="pub-btn is-glass is-lg" onClick={online}><Icon name="globe" size={17} />{t("lp.dl.online")}</button>
            </div>
          </div>
        </section>
      </main>

      <PublicFoot
        note={<p className="pub-small">{t("ln.foot.indep")}</p>}
        links={<>
          {links.pricing && <a href={links.pricing}>{t("lp.foot.pricing")}</a>}
          <a href="/telecharger">{t("lp.foot.apps")}</a>
          {links.terms && <a href={links.terms}>{t("lp.foot.terms")}</a>}
          {links.legal && <a href={links.legal}>{t("lp.foot.legal")}</a>}
          <a href={links.privacy ?? "/confidentialite"}>{t("lp.foot.privacy")}</a>
        </>}
      />
    </div>
  );
}
