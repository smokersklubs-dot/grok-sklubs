/**
 * « Télécharger » on the landing page (Landing.tsx): four honest cards from GET /api/downloads (LandingApps.tsx).
 *  - Web: opens the app (sign-in), nothing to install;
 *  - Android: first the web app's install (AndroidInstall.tsx: the browser's own dialog, else the steps for the browser
 *    in use), because the APK is blocked by Samsung's Auto Blocker and Google Play Protect on many phones; the APK
 *    (this server's file, or the newest one of a GitHub release; the older WebView build said to be one) folded under
 *    « Fichier APK (avancé) »;
 *  - Ordinateur (with the Relais built in): the visitor's system first, else every desktop build there is; none → « Bientôt »
 *    and the releases page; Mac without a build → « bientôt »;
 *  - iPhone / iPad: « Bientôt », the web app meanwhile.
 */
import type { ReactNode } from "react";
import { useT, type Key } from "../i18n";
import { desktopApp } from "../lib/desktop";
import { DOWNLOAD_PATH, type Os } from "../lib/platform";
import type { AppDownloads, DesktopDownload } from "../types";
import { ApkAdvanced, PlaySoon, PwaInstall } from "./AndroidInstall";
import { Icon, type IconName } from "./Icon";
import { mbOf } from "./LandingApps";

const OS_NAME: Record<DesktopDownload["os"], Key> = { windows: "dl.os.windows", mac: "dl.os.mac", linux: "dl.os.linux" };
const KIND: Record<DesktopDownload["kind"], string> = { exe: ".exe", zip: ".zip", dmg: ".dmg", AppImage: "AppImage", deb: ".deb", rpm: ".rpm" };
const ORDER: Record<DesktopDownload["kind"], number> = { exe: 0, dmg: 0, deb: 0, rpm: 1, AppImage: 1, zip: 1 };

function Card({ icon, title, text, children, mine, soon }: { icon: IconName; title: string; text: string; children: ReactNode; mine?: boolean; soon?: boolean }) {
  const t = useT();
  return (
    <article className={`ln-dl pub-glow ln-reveal ${mine ? "is-mine" : ""}`}>
      <div className="ln-dl-head">
        <span className="ln-dl-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
        <h3>{title}</h3>
        {mine && <span className="pub-pill is-brand">{t("lp.apps.yours")}</span>}
        {soon && <span className="pub-pill">{t("ln.soon")}</span>}
      </div>
      <p className="ln-dl-text">{text}</p>
      <div className="ln-dl-action">{children}</div>
    </article>
  );
}

export function LandingDownloads({ data, os, onOnline }: { data: AppDownloads | null | undefined; os: Os | null; onOnline: () => void }) {
  const t = useT();
  const inApp = !!desktopApp();
  const desktopOs = os === "windows" || os === "mac" || os === "linux" ? os : null;
  const files = [...(data?.desktop ?? [])].sort((a, b) => Number(b.os === desktopOs) - Number(a.os === desktopOs) || ORDER[a.kind] - ORDER[b.kind]);
  // One button per system: its preferred build (installer before archive).
  const best = files.filter((f, i) => files.findIndex((g) => g.os === f.os) === i);
  const releases = data?.releasesUrl ?? "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  const loading = data === undefined;
  return (
    <>
      {inApp && <p className="ln-note" role="status">{t("lp.apps.inApp")}</p>}
      <div className="ln-dls">
        <Card icon="globe" title={t("ln.dl.web.t")} text={t("ln.dl.web")} mine={os === "ios" || (!desktopOs && os !== "android")}>
          <button type="button" className="btn btn-primary btn-block" onClick={onOnline}><Icon name="globe" size={15} />{t("ln.dl.web.btn")}</button>
          <p className="ln-dl-meta">{t("lp.apps.web.meta")}</p>
        </Card>

        <Card icon="smartphone" title={t("ln.dl.android.t")} text={t("ln.dl.android")} mine={os === "android"}>
          <PwaInstall os={os} />
          <ApkAdvanced data={data} />
          <PlaySoon />
        </Card>

        <Card icon="monitor" title={t("ln.dl.desktop.t")} text={t("ln.dl.desktop")} mine={!!desktopOs} soon={!loading && best.length === 0}>
          {best.length ? (
            <>
              {best.map((f, i) => (
                <a key={f.name} className={`btn btn-block ${i === 0 && f.os === desktopOs ? "btn-primary" : ""}`} href={f.url} download={f.name}>
                  <Icon name="download" size={15} />{t("ln.dl.for", { os: t(OS_NAME[f.os]) })}
                  <span className="ln-dl-kind">{KIND[f.kind]} · {t("dl.mb", { n: mbOf(f.size) })}</span>
                </a>
              ))}
              {os === "windows" && best.some((f) => f.os === "windows") && <p className="ln-dl-warn"><Icon name="shield" size={14} /><span>{t("lp.smartscreen")}</span></p>}
              {!best.some((f) => f.os === "mac") && <p className="ln-dl-meta">{t("ln.dl.macSoon")}</p>}
            </>
          ) : (
            <>
              <a className="btn btn-block" href={releases} target="_blank" rel="noopener noreferrer"><Icon name="external" size={15} />{t("dl.releases")}</a>
              {!loading && <p className="ln-dl-meta">{t("ln.dl.desktopSoon")}</p>}
            </>
          )}
        </Card>

        <Card icon="smartphone" title={t("ln.dl.ios.t")} text={t("ln.dl.ios")} soon>
          <button type="button" className="btn btn-block" onClick={onOnline}><Icon name="globe" size={15} />{t("lp.dl.online")}</button>
          <p className="ln-dl-meta">{t("ln.dl.iosMeta")}</p>
        </Card>
      </div>
      <p className="ln-dl-foot"><a href={DOWNLOAD_PATH}>{t("ln.dl.all")} →</a></p>
    </>
  );
}
