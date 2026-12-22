/**
 * The public download page, at /telecharger (linked from the landing page, the sign-in page and Settings). Its own
 * chunk (App.tsx), in the landing page's owner-approved look (always light, charbon ink, the companions' gradient:
 * styles/lx-*.css, plus styles/download.css for its own parts). Sections, one module each in components/download/:
 * the hero with the visitor's file and the scene video, the coloured platform cards, the phone, the install steps per
 * system, the first five minutes, requirements and what is new, every file with its checksum (DownloadPlatforms.tsx),
 * the install questions, the last call.
 * Nothing is invented: every file, size and version comes from GET /api/downloads; a system without a file says so;
 * iPhone and iPad have no app yet (the web app on the home screen); the Linux one-line command shows only when the
 * server lists it. The product name comes from brand.ts.
 */
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { BRAND } from "../brand";
import { setLocale, useLocale, useT, type Key } from "../i18n";
import { applyTheme, useStore } from "../store";
import type { AppDownloads } from "../types";
import { allFiles, filesFor } from "../lib/downloads";
import { visitorOs, type Os } from "../lib/platform";
import { FileTable } from "./DownloadPlatforms";
import { PublicNav, useReveal } from "./PublicChrome";
import { FirstMinutes } from "./download/FirstMinutes";
import { Help } from "./download/Help";
import { Hero } from "./download/Hero";
import { Install } from "./download/Install";
import { Phone } from "./download/Phone";
import { Platforms } from "./download/Platforms";
import { Specs } from "./download/Specs";
import { CAST } from "./landing/data";
import { Foot } from "./landing/Final";
import { Companion, Heading, ToastHost, useLt } from "./landing/kit";
import "../styles/lx-base.css";
import "../styles/lx-sections.css";
import "../styles/lx-more.css";
import "../styles/download.css";
import "../styles/dlx.css";

const TRUST: Key[] = ["dl.trust.free", "dl.trust.github", "dl.trust.sums", "dl.trust.same"];

export default function DownloadPage() {
  const t = useT();
  const lt = useLt();
  const locale = useLocale();
  const [data, setData] = useState<AppDownloads | null | undefined>(undefined);
  const [signupOpen, setSignupOpen] = useState(false); // the app shell, which asks the server, is not mounted here
  useEffect(() => { api<{ signupOpen: boolean }>("GET", "/me").then((me) => setSignupOpen(me.signupOpen), () => undefined); }, []);
  const os = useMemo(visitorOs, []);
  const [chosen, setChosen] = useState<Os>(os ?? "windows");

  // The app shell is not mounted here, so the page applies the saved theme itself (once); the page itself stays light.
  useEffect(() => { applyTheme(useStore.getState().theme); }, []);
  useEffect(() => { api<AppDownloads>("GET", "/downloads").then(setData, () => setData(null)); }, []);
  useEffect(() => { document.title = lt("dlx.title"); return () => { document.title = BRAND; }; }, [lt]);
  useReveal();

  const releases = data?.releasesUrl ?? "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  // « Publié sur GitHub » and « Empreintes SHA-256 » only when the files really come from a release that has them.
  const fromGitHub = allFiles(data).some((f) => f.sha256Url);
  const mine = filesFor(data, chosen)[0] ?? null;
  const toTop = (e: React.MouseEvent) => { e.preventDefault(); document.getElementById("dl-top")?.scrollIntoView({ block: "center" }); };
  const nav: [string, Key][] = [["/#app", "lx.nav.app"], ["/#equipe", "lx.nav.team"], ["/#metiers", "lx.nav.jobs"], ["#plateformes", "dlx.nav.platforms"], ["#installer", "dlx.nav.install"]];

  return (
    <ToastHost>
      <div className="pub lx dlx">
        <a className="pub-skip" href="#main">{t("lp.skip")}</a>
        <PublicNav
          links={<>{nav.map(([href, k]) => <a key={href} href={href}>{t(k)}</a>)}</>}
          onLocale={(l) => void setLocale(l)}
          signIn={<a className="pub-link-btn" href="/?auth=login">{t("lp.signIn")}</a>}
          cta={<a className="lx-btn is-sm" href="#dl-top" onClick={toTop}>{t("ln.nav.download")}</a>}
          drawerActions={<><a className="lx-btn is-o is-block" href="/?auth=login">{t("lp.signIn")}</a>{signupOpen && <a className="lx-btn is-block" href="/?auth=signup">{t("lp.signUpFree")}</a>}</>}
        />
        <main id="main">
          <Hero data={data} chosen={chosen} onChoose={setChosen} releases={releases} />
          <ul className="dlx-trust" aria-label={t("dl.trust.label")}>
            {TRUST.filter((k) => fromGitHub || (k !== "dl.trust.github" && k !== "dl.trust.sums")).map((k) => <li key={k}>✓ {t(k)}</li>)}
          </ul>
          <Platforms data={data} os={os} releases={releases} />
          <Phone />
          <Install data={data} os={os} />
          <FirstMinutes />
          <Specs data={data} releases={releases} />
          <section id="files" className="lx-sec is-pearl2" aria-labelledby="dl-files-t">
            <div className="lx-wrap">
              <Heading id="dl-files-t" eyebrow={t("dl.table.kicker")} title={t("dl.table.title")} grad={t("dlx.files.grad")} lead={t("dl.table.sub")} />
              <FileTable data={data} releases={releases} />
            </div>
          </section>
          <Help />
          <section className="lx-sec dlx-final" aria-labelledby="dl-final-t">
            <div className="lx-wrap">
              <div className="dlx-crew2" aria-hidden="true">
                <Companion id={CAST.mint.id} mood="wave" size={120} lazy /><Companion id={CAST.nimbus.id} mood="wave" size={170} lazy /><Companion id={CAST.juno.id} mood="wave" size={120} lazy />
              </div>
              <h2 id="dl-final-t" className="lx-h2">{t("dlx.final.title")} <span className="lx-g">{t("dlx.final.grad")}</span></h2>
              <p className="lx-lead">{lt("dlx.final.lead")}</p>
              <div className="lx-ctas">
                {mine ? <a className="lx-btn" href={mine.url} download={mine.name}><span aria-hidden="true">⬇</span>{t("dl.get")}</a> : <a className="lx-btn" href="#plateformes"><span aria-hidden="true">⬇</span>{t("dl.get")}</a>}
                <a className="lx-btn is-o" href="/">{t("dlx.final.back")}</a>
              </div>
            </div>
          </section>
        </main>
        <Foot
          product={<>{nav.slice(0, 3).map(([href, k]) => <a key={href} href={href}>{t(k)}</a>)}</>}
          get={<><a href="#plateformes">{t("dlx.nav.platforms")}</a><a href="#installer">{t("dlx.nav.install")}</a><a href="#notes">{t("dlx.spec.eyebrow")}</a></>}
          legal={<><a href="/">{t("dl.back")}</a><a href={locale === "fr" ? "/confidentialite" : "/privacy"}>{t("lp.foot.privacy")}</a></>}
        />
      </div>
    </ToastHost>
  );
}
