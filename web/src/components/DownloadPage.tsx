/**
 * The public "Télécharger Sklubot" page, at /telecharger (linked from the landing page, the sign-in page and Settings).
 * Its own chunk (App.tsx), in the landing page's look (PublicChrome.tsx, public.css; its own parts in download.css):
 * the visitor's system first, with the right file from GET /api/downloads behind the big button; then every system
 * as a card (DownloadPlatforms.tsx: files, oldest system supported, other ways to install, release notes, SHA-256),
 * every file in one table with how to check it, the first launch of the unsigned apps (Windows SmartScreen « Exécuter
 * quand même », macOS « Ouvrir quand même », in two tabs), the usage video, and the way to an account.
 * Nothing is invented: a system without a file says so; iPhone and iPad have no app (the web app on the home screen);
 * the hero picture is our own release banner (web/public/promo/download).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { setLocale, useLocale, useT, type Key } from "../i18n";
import { applyTheme, useStore } from "../store";
import type { AppDownloads } from "../types";
import { desktopApp } from "../lib/desktop";
import { allFiles, filesFor, mbOf } from "../lib/downloads";
import { visitorOs, type Os } from "../lib/platform";
import { PwaInstall } from "./AndroidInstall";
import { FileTable, FILE_LABEL, IosSteps, PLATFORMS, PlatformGrid, ReleaseLinks } from "./DownloadPlatforms";
import { Icon } from "./Icon";
import { MediaVideo } from "./MediaVideo";
import { Bot, FALLBACK } from "./LandingVisuals";
import { PromoArt } from "./PromoArt";
import { PublicFoot, PublicNav, SectionHead, useReveal, useSpotlight } from "./PublicChrome";
import "../styles/landing.css";
import "../styles/launch.css";
import "../styles/download.css";

const SS_STEPS: [Key, Key][] = [["dl.ss.s1t", "dl.ss.s1"], ["dl.ss.s2t", "dl.ss.s2"], ["dl.ss.s3t", "dl.ss.s3"]];
const MAC_STEPS: [Key, Key][] = [["dl.mac.s1t", "dl.mac.s1"], ["dl.mac.s2t", "dl.mac.s2"], ["dl.mac.s3t", "dl.mac.s3"]];

/** The SmartScreen warning, drawn plainly (not a copy of Windows): the message, the link, then the button. */
function SmartScreenScene() {
  const t = useT();
  return (
    <div className="dlp-scene" role="img" aria-label={t("dl.ss.mockLabel")}>
      <div className="dlp-mock" aria-hidden="true">
        <p className="dlp-mock-title">{t("dl.ss.mockTitle")}</p>
        <span className="dlp-mock-lines"><i /><i /></span>
        <span className="dlp-mock-link"><b>2</b>{t("dl.ss.mockMore")}</span>
        <span className="dlp-mock-actions"><span className="dlp-mock-key is-go"><b>3</b>{t("dl.ss.mockRun")}</span><span className="dlp-mock-key">{t("dl.ss.mockDont")}</span></span>
      </div>
    </div>
  );
}

/** macOS's Privacy & Security setting, drawn plainly (not a copy of macOS): the blocked app and « Ouvrir quand même ». */
function MacScene() {
  const t = useT();
  return (
    <div className="dlp-scene is-mac" role="img" aria-label={t("dl.mac.mockLabel")}>
      <div className="dlp-mock" aria-hidden="true">
        <span className="dlp-mock-dots"><i /><i /><i /></span>
        <p className="dlp-mock-title"><Icon name="lock" size={15} />{t("dl.mac.mockTitle")}</p>
        <span className="dlp-mock-lines"><i /><i /></span>
        <p className="dlp-mock-text">{t("dl.mac.mockText")}</p>
        <span className="dlp-mock-actions"><span className="dlp-mock-key is-go"><b>3</b>{t("dl.mac.mockBtn")}</span></span>
      </div>
    </div>
  );
}

function Steps({ steps }: { steps: [Key, Key][] }) {
  const t = useT();
  return (
    <ol className="dlp-steps">
      {steps.map(([title, text], i) => <li key={title}><span className="dlp-step-n" aria-hidden="true">{i + 1}</span><div><h3>{t(title)}</h3><p>{t(text)}</p></div></li>)}
    </ol>
  );
}

/** First launch of the unsigned apps: Windows and macOS in two tabs (arrow keys move between them). */
function FirstLaunch({ os }: { os: Os | null }) {
  const t = useT();
  const [tab, setTab] = useState<"windows" | "mac">(os === "mac" ? "mac" : "windows");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabs: ("windows" | "mac")[] = ["windows", "mac"];
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + 1) % 2];
    setTab(next);
    refs.current[tabs.indexOf(next)]?.focus();
  };
  return (
    <section className="dlp-section" id="smartscreen" aria-labelledby="first-title">
      <div className="pub-in">
        <SectionHead id="first-title" kicker={t("dl.first.kicker")} title={t("dl.first.title")} sub={t("dl.first.sub")} />
        <div className="dlp-tabs ln-reveal" role="tablist" aria-label={t("dl.first.tabs")} onKeyDown={onKey}>
          {tabs.map((id, i) => (
            <button key={id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
              <Icon name="monitor" size={15} />{t(`dl.os.${id}` as Key)}
            </button>
          ))}
        </div>
        <div className="dlp-first pub-glow ln-reveal" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab}>
          <div className="dlp-first-copy">
            {tab === "windows" && <p className="dlp-first-lead">{t("dl.ss.title")}</p>}
            <Steps steps={tab === "windows" ? SS_STEPS : MAC_STEPS} />
          </div>
          {tab === "windows" ? <SmartScreenScene /> : <MacScene />}
        </div>
      </div>
    </section>
  );
}

/** The hero's picture: our release banner's art (the "S" mark linked to a computer), a phone screenshot and the team. */
function HeroArt({ version }: { version: string }) {
  const t = useT();
  return (
    <div className="dlp-art" role="img" aria-label={t("dl.artAlt")}>
      <div className="dlp-art-glow" aria-hidden="true" />
      <div className="dlp-art-frame" aria-hidden="true">
        <picture>
          <source srcSet="/promo/download/desktop-art.avif" type="image/avif" />
          <img src="/promo/download/desktop-art.webp" width={760} height={640} alt="" decoding="async" fetchPriority="high" />
        </picture>
        <div className="dlp-art-sheen" />
      </div>
      <div className="dlp-art-phone" aria-hidden="true">
        <img className="ln-shot-light" src="/promo/shots/meeting-light.webp" width={960} height={1280} alt="" loading="lazy" decoding="async" />
        <img className="ln-shot-dark" src="/promo/shots/meeting-dark.webp" width={960} height={1280} alt="" loading="lazy" decoding="async" />
      </div>
      <div className="dlp-art-cast" aria-hidden="true">{FALLBACK.slice(0, 3).map((b, i) => <Bot key={b.name} b={{ name: b.name, job: "", look: b.look }} size={i === 1 ? 64 : 50} state={i === 1 ? "happy" : "idle"} />)}</div>
      {version && <p className="dlp-art-chip" aria-hidden="true"><span className="dlp-art-dot" />{t("dl.version", { v: version })}</p>}
    </div>
  );
}

const TRUST: { icon: "shield" | "external" | "users" | "bolt"; key: Key }[] = [
  { icon: "bolt", key: "dl.trust.free" },
  { icon: "external", key: "dl.trust.github" },
  { icon: "shield", key: "dl.trust.sums" },
  { icon: "users", key: "dl.trust.same" },
];

export default function DownloadPage() {
  const t = useT();
  const locale = useLocale();
  const [data, setData] = useState<AppDownloads | null | undefined>(undefined);
  const os = useMemo(visitorOs, []);
  const inDesktopApp = !!desktopApp();

  // The app shell is not mounted here, so the page applies the saved theme itself (once).
  useEffect(() => { applyTheme(useStore.getState().theme); }, []);
  useEffect(() => { api<AppDownloads>("GET", "/downloads").then(setData, () => setData(null)); }, []);
  useEffect(() => { document.title = t("dl.title"); }, [t]);
  useReveal();
  useSpotlight();

  const releases = data?.releasesUrl ?? "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  const mine = filesFor(data, os)[0] ?? null;
  const osName = os ? t(`dl.os.${os}` as Key) : "";
  const min = os ? PLATFORMS.find((p) => p.os === os)?.min : undefined;
  const desktopVersion = data?.desktop?.[0]?.version ?? "";
  // « Publié sur GitHub » and « Empreintes SHA-256 » only when the files really come from a release that has them.
  const fromGitHub = allFiles(data).some((f) => f.sha256Url);

  /** The visitor's own choice, in the hero card. */
  const pick = () => {
    if (inDesktopApp) return <p className="dlp-pick-note" role="status"><Icon name="check" size={15} />{t("dl.inApp")}</p>;
    if (os === "ios") {
      return (
        <>
          <p className="dlp-honest"><Icon name="info" size={15} /><span>{t("dl.ios.hint")}</span></p>
          <IosSteps />
          <a className="pub-btn is-primary is-lg is-block" href="/?auth=login"><Icon name="globe" size={17} />{t("lp.dl.online")}</a>
        </>
      );
    }
    if (mine) {
      return (
        <>
          <a className="pub-btn is-primary is-lg is-block dlp-go" href={mine.url} download={mine.name}>
            <Icon name="download" size={18} />
            <span>{t("dl.btn", { os: osName })}</span>
            <span className="dlp-go-sub">{t(FILE_LABEL[mine.kind])} · {t("dl.mb", { n: mbOf(mine.size) })}</span>
          </a>
          <div className="dlp-pick-facts">
            {min && <span><Icon name="check" size={13} />{t(min)}</span>}
            <ReleaseLinks file={mine} releases={releases} />
          </div>
          {os === "android" && (
            <details className="dlp-ways">
              <summary><Icon name="chevronRight" size={14} />{t("dl.android.web")}</summary>
              <div className="dlp-ways-body"><PwaInstall os={os} /></div>
            </details>
          )}
          <div className="dlp-pick-alt">
            <a href="#all">{t("dl.otherSystems")} <span aria-hidden="true">↓</span></a>
            <a href="/?auth=login">{t("lp.dl.online")} <span aria-hidden="true">→</span></a>
          </div>
        </>
      );
    }
    if (data === undefined && os) return <p className="dlp-loading" aria-busy="true">{t("dl.loading")}</p>;
    return (
      <>
        {os && <p className="dlp-honest"><Icon name="info" size={15} /><span>{t("dl.noFile", { os: osName })}</span></p>}
        <div className="dlp-cta">
          <a className="pub-btn is-primary is-lg" href="/?auth=login"><Icon name="globe" size={17} />{t("lp.dl.online")}</a>
          <a className="pub-btn is-ghost is-lg" href="#all"><Icon name="download" size={16} />{t("dl.otherSystems")}</a>
        </div>
      </>
    );
  };

  return (
    <div className="pub dlp">
      <a className="pub-skip" href="#main">{t("lp.skip")}</a>
      <PublicNav
        onLocale={(l) => void setLocale(l)}
        signIn={<a className="pub-link-btn" href="/?auth=login">{t("lp.signIn")}</a>}
        cta={<a className="pub-btn is-primary is-sm" href="/?auth=signup">{t("lp.signUp")}</a>}
      />

      <main id="main">
        <section className="dlp-hero" aria-labelledby="dl-h1">
          <div className="pub-aurora" aria-hidden="true"><i /><i /><i /></div>
          <div className="pub-grid-bg" aria-hidden="true" />
          <div className="pub-in dlp-hero-in">
            <div className="dlp-hero-copy">
              <p className="pub-badge is-plain ln-up"><span className="pub-badge-dot" aria-hidden="true"><Icon name="download" size={13} /></span>{t("dl.eyebrow")}</p>
              <h1 id="dl-h1" className="dlp-h1 ln-up" style={{ "--d": 1 } as React.CSSProperties}>{t("dl.h1a")}<em>{t("dl.h1em")}</em></h1>
              <p className="dlp-intro ln-up" style={{ "--d": 2 } as React.CSSProperties}>{t("dl.intro")}</p>
              {data === null && <p className="ln-note" role="status">{t("dl.failed")}</p>}
              <div className="dlp-pick ln-up" style={{ "--d": 3 } as React.CSSProperties}>
                {os && <p className="dlp-pick-for"><Icon name={os === "ios" || os === "android" ? "smartphone" : "monitor"} size={15} />{t("dl.forYou")} · <b>{osName}</b></p>}
                {pick()}
              </div>
              <nav className="dlp-chips ln-up" style={{ "--d": 4 } as React.CSSProperties} aria-label={t("dl.platforms")}>
                {PLATFORMS.map((p) => <a key={p.os} href={`#os-${p.os}`} className={p.os === os ? "is-mine" : ""}><Icon name={p.icon} size={14} />{t(`dl.os.${p.os}` as Key)}</a>)}
              </nav>
            </div>
            <div className="dlp-hero-art ln-up" style={{ "--d": 3 } as React.CSSProperties}><HeroArt version={desktopVersion} /></div>
          </div>
          <ul className="pub-in dlp-trust" aria-label={t("dl.trust.label")}>
            {TRUST.filter((x) => fromGitHub || (x.key !== "dl.trust.github" && x.key !== "dl.trust.sums")).map((x) => <li key={x.key}><Icon name={x.icon} size={15} />{t(x.key)}</li>)}
          </ul>
          <div className="pub-in"><PromoArt art="telecharger" className="dlp-hero-pic ln-up" sizes="(min-width: 1240px) 1200px, calc(100vw - 32px)" alt={t("promo.alt.telecharger")} /></div>
        </section>

        <section className="dlp-section is-tint" id="all" aria-labelledby="all-title">
          <div className="pub-in">
            <SectionHead id="all-title" kicker={t("dl.all.kicker")} title={t("dl.all.title")} sub={t("dl.all.sub")} />
            <PlatformGrid data={data} os={os} releases={releases} />
            <p className="dlp-foot-note">{t("dl.foot")}</p>
          </div>
        </section>

        <FirstLaunch os={os} />

        <section className="dlp-section is-tint" id="files" aria-labelledby="files-title">
          <div className="pub-in">
            <SectionHead id="files-title" kicker={t("dl.table.kicker")} title={t("dl.table.title")} sub={t("dl.table.sub")} />
            <FileTable data={data} releases={releases} />
          </div>
        </section>

        <section className="dlp-section" id="how" aria-labelledby="how-title">
          <div className="pub-in">
            <SectionHead id="how-title" kicker={t("lp.usage.kicker")} title={t("lp.usage.title")} sub={t("lp.usage.sub")} />
            <div className="dlp-video ln-reveal">
              <MediaVideo kind="usage" />
              <p className="pub-small is-center">{t("lp.usage.note")}</p>
            </div>
          </div>
        </section>

        <section className="ln-final" aria-labelledby="dl-final-title">
          <div className="ln-final-card ln-reveal">
            <div className="ln-final-glow" aria-hidden="true" />
            <div className="ln-final-cast" aria-hidden="true">{FALLBACK.map((b, i) => <Bot key={b.name} b={{ name: b.name, job: "", look: b.look }} size={i === 1 ? 76 : 58} state="happy" />)}</div>
            <h2 id="dl-final-title" className="ln-final-h">{t("dl.final.title")}</h2>
            <p className="ln-final-sub">{t("dl.final.sub")}</p>
            <div className="ln-cta is-center">
              <a className="pub-btn is-primary is-lg" href="/?auth=signup"><span>{t("lp.signUpFree")}</span><span className="pub-btn-arrow" aria-hidden="true">→</span></a>
              <a className="pub-btn is-glass is-lg" href="/?auth=login">{t("lp.signIn")}</a>
            </div>
          </div>
        </section>
      </main>

      <PublicFoot links={<>
        <a href="/">← {t("dl.back")}</a>
        <a href={locale === "fr" ? "/confidentialite" : "/privacy"}>{t("lp.foot.privacy")}</a>
      </>} />
    </div>
  );
}
