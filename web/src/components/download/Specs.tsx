/**
 * « Configuration et nouveautés »: each platform's oldest supported system and its real installer (label and size
 * from GET /api/downloads, « — » when the server has none), then what is new: the real versions on this server with
 * their release notes, and the latest features (no version numbers made up).
 */
import { useT, type Key } from "../../i18n";
import { allFiles, filesFor, mbOf } from "../../lib/downloads";
import type { Os } from "../../lib/platform";
import type { AppDownloads } from "../../types";
import { FILE_LABEL } from "../DownloadPlatforms";
import { Heading } from "../landing/kit";

const ROWS: [Os, Key][] = [["windows", "dl.windows"], ["mac", "dl.mac"], ["linux", "dl.linux"], ["android", "dl.android"], ["ios", "dl.ios"]];

export function Specs({ data, releases }: { data: AppDownloads | null | undefined; releases: string }) {
  const t = useT();
  const versions = [...new Map(allFiles(data).filter((f) => f.version).map((f) => [f.version, f.notesUrl ?? releases])).entries()].slice(0, 3);
  return (
    <section id="notes" className="lx-sec" aria-labelledby="dl-spec-t">
      <div className="lx-wrap">
        <Heading id="dl-spec-t" eyebrow={t("dlx.spec.eyebrow")} title={t("dlx.spec.title")} grad={t("dlx.spec.grad")} />
        <div className="dlx-spec">
          <table className="lx-card dlx-tbl ln-reveal">
            <caption className="sr-only">{t("dlx.spec.caption")}</caption>
            <thead><tr><th scope="col">{t("dl.col.system")}</th><th scope="col">{t("dlx.spec.min")}</th><th scope="col">{t("dl.col.file")}</th></tr></thead>
            <tbody>
              {ROWS.map(([os, min]) => {
                const f = filesFor(data, os)[0];
                return <tr key={os}><th scope="row">{t(`dl.os.${os}` as Key)}</th><td>{t(min)}</td><td>{f ? `${t(FILE_LABEL[f.kind])} · ${t("dl.mb", { n: mbOf(f.size) })}` : "—"}</td></tr>;
              })}
            </tbody>
          </table>
          <div className="lx-card dlx-chg ln-reveal">
            {versions.length > 0 && <p className="dlx-vers">{versions.map(([v, url]) => <a key={v} href={url} target="_blank" rel="noopener noreferrer">{t("dl.version", { v })} · {t("dl.notes")}</a>)}</p>}
            {[1, 2, 3, 4].map((i) => <div key={i} className="dlx-v"><b>{t(`dlx.new.t${i}` as Key)}</b><p>{t(`dlx.new.p${i}` as Key)}</p></div>)}
            <a className="dlx-all" href={releases} target="_blank" rel="noopener noreferrer">{t("dl.allVersions")} ↗</a>
          </div>
        </div>
      </div>
    </section>
  );
}
