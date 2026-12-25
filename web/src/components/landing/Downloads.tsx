/**
 * « Télécharger »: coloured platform cards with real files from GET /api/downloads (LandingApps.tsx), in the look of
 * the download page's prototype. Web opens the app; Android installs the web app first (the APK folded under
 * « avancé », AndroidInstall.tsx); Ordinateur offers one button per system there is a build for, the visitor's own
 * first (none → « Bientôt » and the releases page); iPhone is « Bientôt », the web app meanwhile.
 */
import type { ReactNode } from "react";
import { useT, type Key } from "../../i18n";
import { desktopApp } from "../../lib/desktop";
import { DOWNLOAD_PATH, type Os } from "../../lib/platform";
import type { AppDownloads, DesktopDownload } from "../../types";
import { ApkAdvanced, PlaySoon, PwaInstall } from "../AndroidInstall";
import { Icon } from "../Icon";
import { mbOf } from "../LandingApps";
import { CAST, type CastKey } from "./data";
import { Companion, Heading } from "./kit";

const OS_NAME: Record<DesktopDownload["os"], Key> = { windows: "dl.os.windows", mac: "dl.os.mac", linux: "dl.os.linux" };
const KIND: Record<DesktopDownload["kind"], string> = { exe: ".exe", zip: ".zip", dmg: ".dmg", AppImage: "AppImage", deb: ".deb", rpm: ".rpm" };
const ORDER: Record<DesktopDownload["kind"], number> = { exe: 0, dmg: 0, deb: 0, rpm: 1, AppImage: 1, zip: 1 };

function Card({ who, color, title, sub, children, mine, soon }: { who: CastKey; color: string; title: string; sub: string; children: ReactNode; mine?: boolean; soon?: boolean }) {
  const t = useT();
  return (
    <article className="lx-dlc ln-reveal" style={{ background: color }}>
      <div className="lx-dlc-head">
        <h3>{title}</h3>
        {mine && <span className="lx-pill">{t("lp.apps.yours")}</span>}
        {soon && <span className="lx-pill">{t("ln.soon")}</span>}
      </div>
      <p className="lx-dlc-sub">{sub}</p>
      <div className="lx-dlc-act">{children}</div>
      <Companion id={CAST[who].id} mood="wave" size={110} className="lx-dlc-pic" lazy />
    </article>
  );
}

export function Downloads({ data, os, onOnline }: { data: AppDownloads | null | undefined; os: Os | null; onOnline: () => void }) {
  const t = useT();
  const inApp = !!desktopApp();
  const desktopOs = os === "windows" || os === "mac" || os === "linux" ? os : null;
  const files = [...(data?.desktop ?? [])].sort((a, b) => Number(b.os === desktopOs) - Number(a.os === desktopOs) || ORDER[a.kind] - ORDER[b.kind]);
  const best = files.filter((f, i) => files.findIndex((g) => g.os === f.os) === i);
  const releases = data?.releasesUrl ?? "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  const loading = data === undefined;
  return (
    <section id="download" className="lx-sec is-pearl2" aria-labelledby="lx-dl-t">
      <div className="lx-wrap">
        <Heading id="lx-dl-t" eyebrow={t("ln.dl.kicker")} title={t("lx.dl.title")} grad={t("lx.dl.grad")} lead={t("ln.dl.sub")} />
        {inApp && <p className="lx-fine is-center" role="status">{t("lp.apps.inApp")}</p>}
        <div className="lx-dlg">
          <Card who="mochi" color="#f6b5c6" title={t("ln.dl.web.t")} sub={t("ln.dl.web")} mine={os === "ios" || (!desktopOs && os !== "android")}>
            <button type="button" className="lx-btn" onClick={onOnline}><Icon name="globe" size={15} />{t("ln.dl.web.btn")}</button>
          </Card>
          <Card who="juno" color="#f9c3b1" title={t("ln.dl.android.t")} sub={t("ln.dl.android")} mine={os === "android"}>
            <PwaInstall os={os} />
            <ApkAdvanced data={data} />
            <PlaySoon />
          </Card>
          <Card who="nimbus" color="#bcd6f3" title={t("ln.dl.desktop.t")} sub={t("ln.dl.desktop")} mine={!!desktopOs} soon={!loading && best.length === 0}>
            {best.length ? (
              <>
                {best.map((f) => (
                  <a key={f.name} className="lx-btn" href={f.url} download={f.name}>
                    <Icon name="download" size={15} />{t("ln.dl.for", { os: t(OS_NAME[f.os]) })}<small>{KIND[f.kind]} · {t("dl.mb", { n: mbOf(f.size) })}</small>
                  </a>
                ))}
                {os === "windows" && best.some((f) => f.os === "windows") && <p className="lx-dlc-note">{t("lp.smartscreen")}</p>}
                {!best.some((f) => f.os === "mac") && <p className="lx-dlc-note">{t("ln.dl.macSoon")}</p>}
              </>
            ) : (
              <>
                <a className="lx-btn" href={releases} target="_blank" rel="noopener noreferrer"><Icon name="external" size={15} />{t("dl.releases")}</a>
                {!loading && <p className="lx-dlc-note">{t("ln.dl.desktopSoon")}</p>}
              </>
            )}
          </Card>
          <Card who="mint" color="#b9e8cb" title={t("ln.dl.ios.t")} sub={t("ln.dl.ios")} soon>
            <button type="button" className="lx-btn" onClick={onOnline}><Icon name="globe" size={15} />{t("lp.dl.online")}</button>
            <p className="lx-dlc-note">{t("ln.dl.iosMeta")}</p>
          </Card>
        </div>
        <p className="lx-fine is-center"><a href={DOWNLOAD_PATH}>{t("ln.dl.all")} <span className="lx-arr" aria-hidden="true">→</span></a></p>
      </div>
    </section>
  );
}
