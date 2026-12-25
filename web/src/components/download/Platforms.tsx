/**
 * « Partout où tu travailles »: one coloured card per platform (macOS, Windows, Linux, iPhone and iPad, Android, Web)
 * with a waving companion, the oldest system it runs on, and its real files from GET /api/downloads (lib/downloads.ts),
 * installer first. A platform without a file says so and points to the releases page; iPhone and iPad have no app
 * (the home-screen steps); Android also offers the web app's install. The visitor's own platform is marked « Pour toi ».
 */
import type { ReactNode } from "react";
import { useT, type Key } from "../../i18n";
import { filesFor, installFor, mbOf } from "../../lib/downloads";
import type { Os } from "../../lib/platform";
import type { AppDownloads } from "../../types";
import { PwaInstall } from "../AndroidInstall";
import { FILE_LABEL, IosSteps, OtherWays, ReleaseLinks } from "../DownloadPlatforms";
import { CAST, type CastKey } from "../landing/data";
import { Companion, Heading } from "../landing/kit";

type Target = Os | "web";
const CARDS: { os: Target; who: CastKey; color: string; min: Key }[] = [
  { os: "mac", who: "sage", color: "#cb9be4", min: "dl.mac" },
  { os: "windows", who: "nimbus", color: "#8ab9ea", min: "dl.windows" },
  { os: "linux", who: "lumo", color: "#f6cd58", min: "dl.linux" },
  { os: "ios", who: "mint", color: "#85d6a5", min: "dl.ios" },
  { os: "android", who: "juno", color: "#f59d83", min: "dl.android" },
  { os: "web", who: "mochi", color: "#f1829f", min: "dlx.web.min" },
];

function Card({ os, who, color, title, min, mine, children }: { os: Target; who: CastKey; color: string; title: string; min: string; mine: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <li id={`os-${os}`} className={`dlp-os dlx-pc ln-reveal${mine ? " is-mine" : ""}`} style={{ background: color }}>
      {mine && <span className="dlx-rec">{t("dlx.forYou")}</span>}
      <h3>{title}</h3>
      <p className="dlx-min">{min}</p>
      <div className="dlx-opts">{children}</div>
      <Companion id={CAST[who].id} mood="wave" size={150} className="dlx-pc-pic" lazy />
    </li>
  );
}

export function Platforms({ data, os, releases }: { data: AppDownloads | null | undefined; os: Os | null; releases: string }) {
  const t = useT();
  const body = (target: Target) => {
    if (target === "web") return <a className="dlx-opt" href="/?auth=login">{t("dlx.web.open")}<small className="lx-arr" aria-hidden="true">→</small></a>;
    if (target === "ios") return <><IosSteps /><a className="dlx-opt" href="/?auth=login">{t("lp.dl.online")}<small className="lx-arr" aria-hidden="true">→</small></a></>;
    if (data === undefined) return <p className="dlx-min" aria-busy="true">{t("dl.loading")}</p>;
    const files = filesFor(data, target);
    const ways = installFor(data, target);
    if (!files.length) {
      return (
        <>
          <p className="dlp-honest">{t("dl.noFile", { os: t(`dl.os.${target}` as Key) })}</p>
          <OtherWays methods={ways} />
          <a className="dlx-opt" href={releases} target="_blank" rel="noopener noreferrer">{t("dl.releases")}<small aria-hidden="true">↗</small></a>
        </>
      );
    }
    return (
      <>
        {files.map((f) => <a key={f.name} className="dlx-opt" href={f.url} download={f.name}>{t(FILE_LABEL[f.kind])}<small>{t("dl.mb", { n: mbOf(f.size) })}</small></a>)}
        {target === "android" && (
          <details className="dlp-ways">
            <summary>{t("dl.android.web")}</summary>
            <div className="dlp-ways-body"><PwaInstall os={os} /></div>
          </details>
        )}
        <OtherWays methods={ways} />
        <ReleaseLinks file={files[0]} releases={releases} />
      </>
    );
  };
  return (
    <section id="plateformes" className="lx-sec is-first" aria-labelledby="dl-plat-t">
      <div className="lx-wrap">
        <Heading id="dl-plat-t" eyebrow={t("dlx.plat.eyebrow")} title={t("dlx.plat.title")} grad={t("dlx.plat.grad")} lead={t("dlx.plat.lead")} />
        <ul className="dlp-grid dlx-plats">
          {CARDS.map((c) => <Card key={c.os} os={c.os} who={c.who} color={c.color} title={c.os === "web" ? t("ln.dl.web.t") : t(`dl.os.${c.os}` as Key)} min={t(c.min)} mine={c.os === os || (c.os === "web" && !os)}>{body(c.os)}</Card>)}
        </ul>
        <p className="lx-fine is-center">{t("dl.foot")}</p>
      </div>
    </section>
  );
}
