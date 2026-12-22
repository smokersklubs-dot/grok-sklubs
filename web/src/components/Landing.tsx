/**
 * The public landing page (OPEN_SIGNUP=1, server publicsignup.ts): what a signed-out visitor sees at "/" on a server open
 * to sign-ups. Loaded lazily (App.tsx), so the app's own bundle does not carry its code (texts in i18n, "lx.*", plus
 * shared "ln.*" / "lp.*").
 *
 * The owner-approved art direction (December 2026): a long, light page — pearl background, ivory cards, charbon ink,
 * the companions' multicolour gradient on the second half of each heading, heavy tight display type — where a team of
 * animated plush companions works for you. Sections, one module each in components/landing/: the hero (Hero.tsx), the
 * app as an interactive window (AppPreview.tsx), the scene videos (VideoWall.tsx), the team network (Network.tsx, its
 * stage lazy-loaded), the AI models (Models.tsx), the bento of skills, multichat, jobs, automations, results, pépites,
 * team channel, the night band, command, three steps, safety, mobile, comparison, the 177 companions, « Bonjour », teams,
 * the real plans (GET /api/public/landing), questions, the real downloads (GET /api/downloads), the last call.
 *
 * Nothing is presented as a real statistic: figures shown inside demos (mock windows, phones, counters) are marked as
 * examples. The product name comes from brand.ts. Styles: styles/lx-*.css (the page always renders light, its own
 * tokens); 360 px first; every motion pauses off screen or in a hidden tab and is calm under prefers-reduced-motion;
 * videos load only when on screen; no library.
 */
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { BRAND } from "../brand";
import { useLocale, useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { HostedPlan, TeamFileLook } from "../types";
import { planOpen, type OfferFacts } from "../../../server/src/clientshared/publicPlans";
import { useDownloads, visitorOs } from "./LandingApps";
import { PublicNav, reducedMotion, useReveal } from "./PublicChrome";
import { AppPreview } from "./landing/AppPreview";
import { Automations } from "./landing/Automations";
import { Bento } from "./landing/Bento";
import { Command } from "./landing/Command";
import { Compare } from "./landing/Compare";
import { Downloads } from "./landing/Downloads";
import { Faq } from "./landing/Faq";
import { Final, Foot } from "./landing/Final";
import { Hello } from "./landing/Hello";
import { Hero } from "./landing/Hero";
import { Jobs } from "./landing/Jobs";
import { Mobile } from "./landing/Mobile";
import { Models } from "./landing/Models";
import { Multichat } from "./landing/Multichat";
import { Network } from "./landing/Network";
import { Night } from "./landing/Night";
import { Pepite } from "./landing/Pepite";
import { Plans } from "./landing/Plans";
import { Results } from "./landing/Results";
import { Security } from "./landing/Security";
import { Steps } from "./landing/Steps";
import { TeamChannel } from "./landing/TeamChannel";
import { Teams } from "./landing/Teams";
import { VideoWall } from "./landing/VideoWall";
import { Wall } from "./landing/Wall";
import { Heading, ToastHost, useLt } from "./landing/kit";
import "../styles/lx-base.css";
import "../styles/lx-sections.css";
import "../styles/lx-more.css";

export { BrandMark } from "./PublicChrome";
export interface LandingTemplate { id: string; title: string; description: string; icon: string; category: string; bots: { name: string; role: string; look: TeamFileLook }[] }
export interface LandingData {
  templates: LandingTemplate[];
  hosted: OfferFacts & { plans: HostedPlan[]; credits?: { packs: { id: string; amountEur: number }[]; payments: boolean; forSale?: boolean }; trialDays: number; freeComputers: "pool" | "personal" | "none"; links: { pricing: string; terms: string; legal: string; privacy: string } } | null;
  verification: boolean;
  turnstile: boolean;
}
type OnAuth = (mode: "login" | "signup", opts?: { plan?: string }) => void;

export default function Landing({ onAuth }: { onAuth: OnAuth }) {
  const t = useT();
  const lt = useLt();
  const loc = useLocale();
  const setLocale = useStore((s) => s.setLocale);
  const [data, setData] = useState<LandingData | null>(null);
  const downloads = useDownloads();
  const os = useMemo(visitorOs, []);
  useEffect(() => { api<LandingData>("GET", `/public/landing?locale=${loc}`).then(setData, () => setData(null)); }, [loc]);
  useEffect(() => {
    document.title = lt("lx.title");
    return () => { document.title = BRAND; };
  }, [lt]);
  useReveal();

  const plans = [...(data?.hosted?.plans ?? [])].sort((a, b) => a.priceEur - b.priceEur || a.position - b.position);
  const links = data?.hosted?.links ?? ({ privacy: loc === "fr" ? "/confidentialite" : "/privacy" } as Partial<NonNullable<LandingData["hosted"]>["links"]>);
  const go = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); };
  const nav: [string, Key][] = [["app", "lx.nav.app"], ["equipe", "lx.nav.team"], ["metiers", "lx.nav.jobs"], ["securite", "ln.nav.safety"], ...(plans.length ? [["plans", "lx.nav.plans"] as [string, Key]] : []), ["download", "ln.nav.download"], ["faq", "ln.nav.faq"]];
  const anchor = ([id, key]: [string, Key]) => <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }}>{t(key)}</a>;
  const contactUrl = data?.hosted?.contactUrl;
  const signup = () => onAuth("signup");
  const online = () => onAuth("login");

  return (
    <ToastHost>
      <div className="pub lx">
        <a className="pub-skip" href="#main">{t("lp.skip")}</a>
        <PublicNav
          links={<>{nav.map(anchor)}</>}
          onLocale={(l) => void setLocale(l)}
          signIn={<button type="button" className="pub-link-btn" onClick={online}>{t("lp.signIn")}</button>}
          cta={<button type="button" className="lx-btn is-sm" onClick={signup}>{t("ln.cta.start")}</button>}
          drawerActions={<>
            <button type="button" className="lx-btn is-o is-block" onClick={online}>{t("lp.signIn")}</button>
            <button type="button" className="lx-btn is-block" onClick={signup}>{t("lp.signUpFree")}</button>
          </>}
        />
        <main id="main">
          <Hero onSignup={signup} onLogin={online} go={go} />
          <section id="app" className="lx-sec is-first" aria-labelledby="lx-app-t">
            <div className="lx-wrap">
              <Heading id="lx-app-t" eyebrow={t("lx.app.eyebrow")} title={t("lx.app.title")} grad={t("lx.app.grad")} lead={t("lx.app.lead")} />
              <AppPreview />
            </div>
          </section>
          <VideoWall />
          <Network />
          <Models />
          <Bento meetings={!!data && (!data.hosted || plans.some((p) => p.meetings && planOpen(p, data.hosted!.payable)))} />
          <Multichat />
          <Jobs />
          <Automations />
          <Results />
          <Pepite />
          <TeamChannel />
          <Night />
          <Command />
          <Steps />
          <Security />
          <Mobile go={go} />
          <Compare />
          <Wall />
          <Hello />
          <Teams onSignup={signup} contactUrl={contactUrl} />
          {data?.hosted && plans.length > 0 && <Plans plans={plans} offer={data.hosted} loc={loc} pricing={links.pricing} onPick={(plan) => onAuth("signup", { plan })} />}
          <Faq />
          <Downloads data={downloads} os={os} onOnline={online} />
          <Final onSignup={signup} go={go} />
        </main>
        <Foot
          product={<>{nav.slice(0, 4).map(anchor)}</>}
          legal={<>
            {links.pricing && <a href={links.pricing}>{t("lp.foot.pricing")}</a>}
            {links.terms && <a href={links.terms}>{t("lp.foot.terms")}</a>}
            {links.legal && <a href={links.legal}>{t("lp.foot.legal")}</a>}
            <a href={links.privacy ?? "/confidentialite"}>{t("lp.foot.privacy")}</a>
            {contactUrl && <a href={contactUrl}>{t("lp.foot.contact")}</a>}
            <a href="/licences">{t("lp.foot.licences")}</a>
          </>}
        />
      </div>
    </ToastHost>
  );
}
