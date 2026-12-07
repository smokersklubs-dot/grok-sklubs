/**
 * The public "Télécharger Sklubot" page, at /telecharger (linked from the landing page, the sign-in page and Settings).
 * Its own chunk (App.tsx), in the landing page's look (PublicChrome.tsx, public.css; its own parts in download.css):
 * the visitor's system first with its file from GET /api/downloads (on Android: the web app's install first, the APK
 * folded as « avancé », AndroidInstall.tsx; on iPhone: the three taps of « Sur l'écran d'accueil »), the systems as
 * chips, every file of every system with its size, the first launch of the unsigned apps (Windows SmartScreen « Exécuter
 * quand même », macOS « Ouvrir quand même », in two tabs), the usage video, and the way to an account.
 * Nothing is invented: a system without a file says so; the pictures are real screenshots of the app (sample data).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { setLocale, useLocale, useT, type Key } from "../i18n";
import { applyTheme, useStore } from "../store";
import type { AppDownloads, DesktopDownload } from "../types";
import { desktopApp } from "../lib/desktop";
import { visitorOs, type Os } from "../lib/platform";
import { ApkAdvanced, PlaySoon, PwaInstall } from "./AndroidInstall";
import { Icon, type IconName } from "./Icon";
import { DL_LABEL, mbOf, pickFile } from "./LandingApps";
import { MediaVideo } from "./MediaVideo";
import { Bot, FALLBACK } from "./LandingVisuals";
import { PromoArt } from "./PromoArt";
import { PublicFoot, PublicNav, SectionHead, useReveal, useSpotlight } from "./PublicChrome";
import "../styles/landing.css";
import "../styles/launch.css";
import "../styles/download.css";

const DESKTOP_LABEL: Record<DesktopDownload["kind"], Key> = {
  exe: "dl.file.exe",
  zip: "dl.file.zip",
  dmg: "dl.file.dmg",
  AppImage: "dl.file.appimage",
  deb: "dl.file.deb",
};

const SECTIONS: { os: Os; icon: IconName; title: Key; hint: Key }[] = [
  { os: "windows", icon: "monitor", title: "dl.windows", hint: "dl.windows.hint" },
  { os: "mac", icon: "monitor", title: "dl.mac", hint: "dl.mac.hint" },
  { os: "linux", icon: "terminal", title: "dl.linux", hint: "dl.linux.hint" },
  { os: "android", icon: "smartphone", title: "dl.android", hint: "dl.android.hint" },
  { os: "ios", icon: "smartphone", title: "dl.ios", hint: "dl.ios.hint" },
];
const SS_STEPS: [Key, Key][] = [["dl.ss.s1t", "dl.ss.s1"], ["dl.ss.s2t", "dl.ss.s2"], ["dl.ss.s3t", "dl.ss.s3"]];
const MAC_STEPS: [Key, Key][] = [["dl.mac.s1t", "dl.mac.s1"], ["dl.mac.s2t", "dl.mac.s2"], ["dl.mac.s3t", "dl.mac.s3"]];
const IOS_STEPS: { icon: IconName; text: Key }[] = [{ icon: "globe", text: "dl.ios.s1" }, { icon: "upload", text: "dl.ios.s2" }, { icon: "plus", text: "dl.ios.s3" }];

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

/** « Sur l'écran d'accueil » in three taps (iPhone and iPad have no app to download). */
function IosSteps() {
  const t = useT();
  return (
    <div className="dlp-ios">
      <p className="dlp-ios-title">{t("dl.ios.stepsLabel")}</p>
      <ol>{IOS_STEPS.map((s, i) => <li key={s.text}><span className="dlp-ios-icon" aria-hidden="true"><Icon name={s.icon} size={16} /></span><span><b>{i + 1}.</b> {t(s.text)}</span></li>)}</ol>
    </div>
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

/** The hero's picture: the app on a computer and on a phone (real screenshots, sample data), the team perched on top. */
function Devices() {
  const t = useT();
  return (
    <div className="dlp-devices" role="img" aria-label={t("dl.shotAlt")}>
      <div className="dlp-cast" aria-hidden="true">{FALLBACK.map((b, i) => <Bot key={b.name} b={{ name: b.name, job: "", look: b.look }} size={i === 1 || i === 2 ? 74 : 58} state={i === 1 ? "happy" : i === 2 ? "working" : "idle"} />)}</div>
      <div className="dlp-laptop" aria-hidden="true">
        <span className="dlp-laptop-bar"><i /><i /><i /><b>Sklubot</b></span>
        <img className="ln-shot-light" src="/promo/shots/chat-light.webp" width={1600} height={1000} alt="" decoding="async" />
        <img className="ln-shot-dark" src="/promo/shots/chat-dark.webp" width={1600} height={1000} alt="" decoding="async" />
      </div>
      <div className="dlp-phone" aria-hidden="true">
        <img className="ln-shot-light" src="/promo/shots/meeting-light.webp" width={960} height={1280} alt="" loading="lazy" decoding="async" />
        <img className="ln-shot-dark" src="/promo/shots/meeting-dark.webp" width={960} height={1280} alt="" loading="lazy" decoding="async" />
      </div>
    </div>
  );
}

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
  const order = os ? [...SECTIONS.filter((s) => s.os === os), ...SECTIONS.filter((s) => s.os !== os)] : SECTIONS;
  const mine = pickFile(data ?? null, os);
  const myLabel = os ? DL_LABEL[os] : undefined;
  const osName = os ? t(`dl.os.${os}` as Key) : "";

  const files = (target: Os) => {
    if (target === "ios") return <IosSteps />;
    if (target === "android") {
      // An Android visitor already has the web app's install at the top: here, only the APK (folded) and Google Play.
      return <div className="dlp-android">{os !== "android" && <PwaInstall os={os} />}<ApkAdvanced data={data} /><PlaySoon /></div>;
    }
    const list = (data?.desktop ?? []).filter((f) => f.os === target);
    return (
      <>
        {list.map((f, i) => (
          <a key={f.name} className={`btn ${os === target && i === 0 ? "btn-primary" : ""}`} href={f.url} download={f.name} title={f.name}>
            <Icon name="download" size={15} /> {t(DESKTOP_LABEL[f.kind])} · {t("dl.mb", { n: mbOf(f.size) })}
          </a>
        ))}
        <a className="btn btn-ghost btn-small" href={releases} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} /> {t(list.length ? "dl.allVersions" : "dl.releases")}</a>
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
              {inDesktopApp && <p className="ln-note" role="status">{t("dl.inApp")}</p>}
              {data === null && <p className="ln-note" role="status">{t("dl.failed")}</p>}
              {!inDesktopApp && (
                os === "android" ? (
                  <div className="dlp-pick ln-up" id="android-install" style={{ "--d": 3 } as React.CSSProperties}>
                    <p className="dlp-pick-for"><Icon name="smartphone" size={15} />{t("dl.forYou")} · <b>{osName}</b></p>
                    <h2 className="dlp-pick-title">{t("ai.title")}</h2>
                    <PwaInstall os={os} />
                    <a className="pub-btn is-ghost" href="/?auth=login"><Icon name="globe" size={16} />{t("lp.dl.online")}</a>
                    <p className="dlp-meta"><a href="#all">{t("ai.apk.where")}</a></p>
                  </div>
                ) : (
                  <div className="dlp-pick ln-up" style={{ "--d": 3 } as React.CSSProperties}>
                    {os && <p className="dlp-pick-for"><Icon name={os === "ios" ? "smartphone" : "monitor"} size={15} />{t("dl.forYou")} · <b>{osName}</b></p>}
                    <div className="dlp-cta">
                      {mine && myLabel ? (
                        <a className="pub-btn is-primary is-lg" href={mine.url} download={mine.name}><Icon name="download" size={17} />{t(myLabel)}</a>
                      ) : data === undefined && myLabel ? (
                        <a className="pub-btn is-primary is-lg" href="#all"><Icon name="download" size={17} />{t(myLabel)}</a>
                      ) : null}
                      <a className={`pub-btn is-lg ${mine || (data === undefined && myLabel) ? "is-ghost" : "is-primary"}`} href="/?auth=login"><Icon name="globe" size={16} />{t("lp.dl.online")}</a>
                    </div>
                    {mine && <p className="dlp-meta">{mine.name} · {mine.version ? t("lp.dl.meta", { v: mine.version, mb: mbOf(mine.size) }) : t("lp.dl.size", { mb: mbOf(mine.size) })}</p>}
                    {os === "ios" && <IosSteps />}
                    {!mine && data !== undefined && os && os !== "ios" && <p className="dlp-meta">{t("dl.noFile", { os: osName })}</p>}
                    {mine && <p className="dlp-meta">{t("dl.appIs")}</p>}
                    {mine && <p className="dlp-meta">{t("dl.onlineHint")}</p>}
                  </div>
                )
              )}
              <nav className="dlp-chips ln-up" style={{ "--d": 4 } as React.CSSProperties} aria-label={t("dl.platforms")}>
                {SECTIONS.map((s) => <a key={s.os} href={`#os-${s.os}`} className={s.os === os ? "is-mine" : ""}><Icon name={s.icon} size={14} />{t(`dl.os.${s.os}` as Key)}</a>)}
              </nav>
            </div>
            <div className="dlp-hero-art ln-up" style={{ "--d": 3 } as React.CSSProperties}><Devices /></div>
          </div>
          <div className="pub-in"><PromoArt art="telecharger" className="dlp-hero-pic ln-up" sizes="(min-width: 1240px) 1200px, calc(100vw - 32px)" alt={t("promo.alt.telecharger")} /></div>
        </section>

        {os === "windows" || os === "mac" ? <FirstLaunch os={os} /> : null}
        <section className="dlp-section is-tint" id="all" aria-labelledby="all-title">
          <div className="pub-in">
            <SectionHead id="all-title" kicker={t("dl.all.kicker")} title={t("dl.all.title")} />
            <ul className="dlp-list">
              {order.map((s, i) => (
                <li key={s.os} id={`os-${s.os}`} className={`dlp-os pub-glow ln-reveal ${s.os === os ? "is-mine" : ""}`} style={{ "--d": i % 3 } as React.CSSProperties}>
                  <div className="dlp-os-head">
                    <span className="pub-icon" aria-hidden="true"><Icon name={s.icon} size={19} /></span>
                    <h3>{t(s.title)}</h3>
                    {s.os === os && <span className="pub-pill is-brand">{t("dl.yours")}</span>}
                  </div>
                  <p className="dlp-os-text">{t(s.hint)}</p>
                  <div className="dlp-files">{files(s.os)}</div>
                </li>
              ))}
            </ul>
            <p className="pub-small is-center">{t("dl.foot")}</p>
          </div>
        </section>

        {os === "windows" || os === "mac" ? null : <FirstLaunch os={os} />}
        <section className="dlp-section is-tint" id="how" aria-labelledby="how-title">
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
