/**
 * The download page's hero (DownloadPage.tsx): the promise, the big button with the right file for the chosen system
 * (the visitor's own first, from GET /api/downloads: label, size and release notes are the file's real ones), a row to
 * pick another system, and the scene video with two waving companions. A system without a file says so and offers the
 * app online; iPhone and iPad have no app (the home-screen way). After a click, a small card says the download started.
 */
import { useState } from "react";
import { useT, type Key } from "../../i18n";
import { desktopApp } from "../../lib/desktop";
import { filesFor, mbOf, type OfferedFile } from "../../lib/downloads";
import type { Os } from "../../lib/platform";
import type { AppDownloads } from "../../types";
import { FILE_LABEL } from "../DownloadPlatforms";
import { CAST } from "../landing/data";
import { Companion, SceneVideo, useLt, useTimers, useToast } from "../landing/kit";

const SYSTEMS: Os[] = ["windows", "mac", "linux", "android", "ios"];

export function Hero({ data, chosen, onChoose, releases }: { data: AppDownloads | null | undefined; chosen: Os; onChoose: (os: Os) => void; releases: string }) {
  const t = useT();
  const lt = useLt();
  const toast = useToast();
  const timers = useTimers();
  const [started, setStarted] = useState<"" | "go" | "done">("");
  const file: OfferedFile | null = filesFor(data, chosen)[0] ?? null;
  const osName = t(`dl.os.${chosen}` as Key);
  const version = data?.desktop?.[0]?.version ?? "";
  const begin = () => {
    timers.clear();
    setStarted("go");
    timers.later(() => setStarted("done"), 1600);
    timers.later(() => setStarted(""), 6000);
  };

  const action = () => {
    if (desktopApp()) return <p className="dlx-meta" role="status">{t("dl.inApp")}</p>;
    if (chosen === "ios") {
      return (
        <>
          <p className="dlp-honest">{t("dl.ios.hint")}</p>
          <div className="dlx-big"><a className="lx-btn is-big" href="/?auth=login">{t("lp.dl.online")}</a><a className="lx-btn is-o is-big" href="#plateformes">{t("dl.otherSystems")}</a></div>
        </>
      );
    }
    if (file) {
      return (
        <>
          <div className="dlx-big">
            <a className="lx-btn is-big dlp-go" href={file.url} download={file.name} onClick={begin}><span aria-hidden="true">⬇</span>{t("dl.btn", { os: osName })}</a>
            <a className="lx-btn is-o is-big" href="#plateformes">{t("dl.otherSystems")}</a>
          </div>
          <p className="dlx-meta">{t(FILE_LABEL[file.kind])} · {t("dl.mb", { n: mbOf(file.size) })}{file.version && <> · {t("dl.version", { v: file.version })}</>} · <a href={file.notesUrl ?? releases} target="_blank" rel="noopener noreferrer">{t("dl.notes")}</a></p>
        </>
      );
    }
    if (data === undefined) return <p className="dlx-meta" aria-busy="true">{t("dl.loading")}</p>;
    return (
      <>
        <p className="dlp-honest">{t("dl.noFile", { os: osName })}</p>
        <div className="dlx-big"><a className="lx-btn is-big" href="/?auth=login">{t("lp.dl.online")}</a><a className="lx-btn is-o is-big" href="#plateformes">{t("dl.otherSystems")}</a></div>
      </>
    );
  };

  return (
    <section className="dlx-hero" aria-labelledby="dl-h1">
      <div className="lx-aura lx-clip" aria-hidden="true"><i /><i /><i /></div>
      <div className="lx-dots" aria-hidden="true" />
      <div className="dlx-grid">
        <div id="dl-top">
          <p className="lx-eyebrow">{version ? t("dlx.eyebrowV", { v: version }) : t("ln.nav.download")}</p>
          <h1 id="dl-h1" className="dlx-h1">{t("dlx.h1a")} <span className="lx-g">{t("dlx.h1b")}</span></h1>
          <p className="lx-lead">{t("dlx.lead")}</p>
          {data === null && <p className="dlp-honest" role="status">{t("dl.failed")}</p>}
          {action()}
          <div className="dlx-others" role="group" aria-label={t("dl.platforms")}>
            {SYSTEMS.map((os) => <button key={os} type="button" aria-pressed={os === chosen} className={os === chosen ? "is-on" : ""} onClick={() => onChoose(os)}>{t(`dl.os.${os}` as Key)}</button>)}
          </div>
        </div>
        <div className="dlx-vis ln-reveal">
          <SceneVideo name="telechargement" label={t("dlx.videoAlt")} className="dlx-hv" />
          <span className="dlx-pop is-a" aria-hidden="true" onClick={() => toast(t("dlx.hi"))}><Companion id={CAST.mint.id} mood="wave" size={150} /></span>
          <span className="dlx-pop is-b" aria-hidden="true" onClick={() => toast(t("dlx.hi"))}><Companion id={CAST.lumo.id} mood="joy" size={150} /></span>
          <span className="lx-chipf is-v1" aria-hidden="true">{t("dlx.chip1")}</span>
          <span className="lx-chipf is-v2 is-gold" aria-hidden="true">{t("dlx.chip2")}</span>
          {started && <p className="dlx-prog" role="status">{started === "go" ? lt("dlx.started", { os: osName }) : lt("dlx.ready")}</p>}
        </div>
      </div>
    </section>
  );
}
