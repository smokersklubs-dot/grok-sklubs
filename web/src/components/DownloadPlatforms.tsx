/**
 * The download page's systems (DownloadPage.tsx): one card per system with its files, the oldest system it runs on,
 * its other ways to install, its checksums and release notes; then every file in one table, and how to check a file.
 * All from GET /api/downloads (lib/downloads.ts): a system without a file says so and offers Sklubot online instead,
 * never a button that leads nowhere. iPhone and iPad have no app: the card says so and gives the home-screen steps.
 */
import { useState, type ReactNode } from "react";
import { useT, type Key } from "../i18n";
import type { AppDownloads, InstallMethod } from "../types";
import { allFiles, filesFor, installFor, mbOf, type OfferedFile } from "../lib/downloads";
import type { Os } from "../lib/platform";
import { PwaInstall } from "./AndroidInstall";
import { Icon, type IconName } from "./Icon";

export const PLATFORMS: { os: Os; icon: IconName; min: Key; hint: Key }[] = [
  { os: "windows", icon: "monitor", min: "dl.windows", hint: "dl.windows.hint" },
  { os: "mac", icon: "monitor", min: "dl.mac", hint: "dl.mac.hint" },
  { os: "linux", icon: "terminal", min: "dl.linux", hint: "dl.linux.hint" },
  { os: "android", icon: "smartphone", min: "dl.android", hint: "dl.android.hint" },
  { os: "ios", icon: "smartphone", min: "dl.ios", hint: "dl.ios.hint" },
];

export const FILE_LABEL: Record<OfferedFile["kind"], Key> = {
  exe: "dl.file.exe",
  zip: "dl.file.zip",
  dmg: "dl.file.dmg",
  AppImage: "dl.file.appimage",
  deb: "dl.file.deb",
  rpm: "dl.file.rpm",
  apk: "dl.file.apk",
};

const IOS_STEPS: { icon: IconName; text: Key }[] = [{ icon: "globe", text: "dl.ios.s1" }, { icon: "upload", text: "dl.ios.s2" }, { icon: "plus", text: "dl.ios.s3" }];

/** A command to copy, with its button (the clipboard may be refused: the command stays selectable). */
export function CopyLine({ command, label }: { command: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1800); }, () => undefined);
  };
  return (
    <div className="dlp-cmd">
      {label && <span className="dlp-cmd-label">{label}</span>}
      <code translate="no">{command}</code>
      <button type="button" className="dlp-cmd-btn" onClick={copy} aria-label={t("dl.copyCmd", { cmd: label ?? command })}>
        <Icon name={done ? "check" : "copy"} size={14} /><span>{t(done ? "dl.copied" : "dl.copy")}</span>
      </button>
    </div>
  );
}

/** « Notes de version » and « SHA-256 » of a release, when the server knows them. */
export function ReleaseLinks({ file, releases }: { file: OfferedFile; releases: string }) {
  const t = useT();
  return (
    <p className="dlp-rel">
      {file.version && <span>{t("dl.version", { v: file.version })}</span>}
      <a href={file.notesUrl ?? releases} target="_blank" rel="noopener noreferrer">{t("dl.notes")}<Icon name="external" size={12} /></a>
      {file.sha256Url && <a href={file.sha256Url} target="_blank" rel="noopener noreferrer">SHA-256<Icon name="external" size={12} /></a>}
    </p>
  );
}

/** The three taps of « Sur l'écran d'accueil » (iPhone and iPad). */
export function IosSteps() {
  const t = useT();
  return (
    <div className="dlp-ios">
      <p className="dlp-ios-title">{t("dl.ios.stepsLabel")}</p>
      <ol>{IOS_STEPS.map((s, i) => <li key={s.text}><span className="dlp-ios-icon" aria-hidden="true"><Icon name={s.icon} size={16} /></span><span><b>{i + 1}.</b> {t(s.text)}</span></li>)}</ol>
    </div>
  );
}

function OtherWays({ methods }: { methods: InstallMethod[] }) {
  const t = useT();
  if (!methods.length) return null;
  return (
    <details className="dlp-ways">
      <summary><Icon name="chevronRight" size={14} />{t("dl.other")}</summary>
      <div className="dlp-ways-body">
        {methods.map((m) => (
          <div key={`${m.method}:${m.command}`} className="dlp-way">
            <CopyLine command={m.command} label={m.method} />
            {m.docsUrl?.startsWith("https://") && <a className="dlp-way-doc" href={m.docsUrl} target="_blank" rel="noopener noreferrer">{t("dl.wayDoc")}<Icon name="external" size={12} /></a>}
          </div>
        ))}
      </div>
    </details>
  );
}

function Card({ os, icon, title, min, hint, mine, children, d }: { os: Os; icon: IconName; title: string; min: string; hint: string; mine: boolean; children: ReactNode; d: number }) {
  const t = useT();
  return (
    <li id={`os-${os}`} className={`dlp-os pub-glow ln-reveal ${mine ? "is-mine" : ""}`} style={{ "--d": d } as React.CSSProperties}>
      <div className="dlp-os-head">
        <span className="dlp-os-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
        <div className="dlp-os-name">
          <h3>{title}</h3>
          <p className="dlp-os-min"><Icon name="check" size={13} />{min}</p>
        </div>
        {mine && <span className="pub-pill is-brand">{t("dl.yours")}</span>}
      </div>
      <p className="dlp-os-text">{hint}</p>
      <div className="dlp-os-body">{children}</div>
    </li>
  );
}

/** One card per system, the visitor's own first. */
export function PlatformGrid({ data, os, releases }: { data: AppDownloads | null | undefined; os: Os | null; releases: string }) {
  const t = useT();
  const order = os ? [...PLATFORMS.filter((p) => p.os === os), ...PLATFORMS.filter((p) => p.os !== os)] : PLATFORMS;
  const body = (target: Os) => {
    if (target === "ios") {
      return (
        <>
          <IosSteps />
          <a className="pub-btn is-ghost dlp-wide" href="/?auth=login"><Icon name="globe" size={16} />{t("lp.dl.online")}</a>
        </>
      );
    }
    const files = filesFor(data, target);
    const ways = installFor(data, target);
    if (data === undefined) return <p className="dlp-loading" aria-busy="true">{t("dl.loading")}</p>;
    if (!files.length) {
      return (
        <>
          <p className="dlp-honest"><Icon name="info" size={15} /><span>{t("dl.noFile", { os: t(`dl.os.${target}` as Key) })}</span></p>
          <OtherWays methods={ways} />
          <a className="pub-btn is-ghost dlp-wide" href="/?auth=login"><Icon name="globe" size={16} />{t("lp.dl.online")}</a>
          <a className="dlp-textlink" href={releases} target="_blank" rel="noopener noreferrer">{t("dl.releases")}<Icon name="external" size={12} /></a>
        </>
      );
    }
    const [main, ...rest] = files;
    return (
      <>
        <a className={`pub-btn dlp-wide dlp-file-main ${target === os ? "is-primary" : "is-ghost"}`} href={main.url} download={main.name}>
          <Icon name="download" size={17} />
          <span className="dlp-file-main-label">{t(FILE_LABEL[main.kind])}</span>
          <span className="dlp-file-main-size">{t("dl.mb", { n: mbOf(main.size) })}</span>
        </a>
        {rest.length > 0 && (
          <ul className="dlp-alt" aria-label={t("dl.altFiles")}>
            {rest.map((f) => (
              <li key={f.name}>
                <a href={f.url} download={f.name}>
                  <span className="dlp-alt-label">{t(FILE_LABEL[f.kind])}</span>
                  <span className="dlp-alt-size">{t("dl.mb", { n: mbOf(f.size) })}</span>
                  <Icon name="download" size={15} />
                </a>
              </li>
            ))}
          </ul>
        )}
        {target === "android" && <p className="dlp-warn"><Icon name="shield" size={14} /><span>{t("ai.apk.warn")}</span></p>}
        {target === "android" && (
          <details className="dlp-ways">
            <summary><Icon name="chevronRight" size={14} />{t("dl.android.web")}</summary>
            <div className="dlp-ways-body"><PwaInstall os={os} /></div>
          </details>
        )}
        <OtherWays methods={ways} />
        <ReleaseLinks file={main} releases={releases} />
      </>
    );
  };
  return (
    <ul className="dlp-grid">
      {order.map((p, i) => (
        <Card key={p.os} os={p.os} icon={p.icon} title={t(`dl.os.${p.os}` as Key)} min={t(p.min)} hint={t(p.hint)} mine={p.os === os} d={i % 3}>
          {body(p.os)}
        </Card>
      ))}
    </ul>
  );
}

/** Every file in one table (rows stack into cards on a phone), then how to check one against SHA256SUMS.txt. */
export function FileTable({ data, releases }: { data: AppDownloads | null | undefined; releases: string }) {
  const t = useT();
  const files = allFiles(data);
  const sums = [...new Set(files.map((f) => f.sha256Url).filter((u): u is string => !!u))];
  return (
    <div className="dlp-table-wrap ln-reveal">
      {files.length ? (
        <table className="dlp-table">
          <caption className="sr-only">{t("dl.table.title")}</caption>
          <thead>
            <tr><th scope="col">{t("dl.col.system")}</th><th scope="col">{t("dl.col.file")}</th><th scope="col">{t("dl.col.version")}</th><th scope="col">{t("dl.col.size")}</th><th scope="col"><span className="sr-only">{t("dl.col.get")}</span></th></tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.name}>
                <th scope="row" data-label={t("dl.col.system")}>{t(`dl.os.${f.os}` as Key)}</th>
                <td data-label={t("dl.col.file")}><span className="dlp-t-file" translate="no">{f.name}</span><span className="dlp-t-kind">{t(FILE_LABEL[f.kind])}</span></td>
                <td data-label={t("dl.col.version")}>{f.version || "—"}</td>
                <td data-label={t("dl.col.size")}>{t("dl.mb", { n: mbOf(f.size) })}</td>
                <td className="dlp-t-get"><a className="dlp-t-btn" href={f.url} download={f.name} aria-label={t("dl.getFile", { name: f.name })}><Icon name="download" size={15} /><span>{t("dl.get")}</span></a></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="dlp-honest is-center"><Icon name="info" size={15} /><span>{data === undefined ? t("dl.loading") : t("dl.noFiles")}</span></p>
      )}
      <div className="dlp-verify">
        <div className="dlp-verify-copy">
          <h3><Icon name="shield" size={16} />{t("dl.verify.title")}</h3>
          <p>{t("dl.verify.text")}</p>
          <p className="dlp-verify-links">
            {sums.map((u) => <a key={u} href={u} target="_blank" rel="noopener noreferrer">SHA256SUMS.txt · {u.match(/\/download\/([^/]+)\//)?.[1] ?? ""}<Icon name="external" size={12} /></a>)}
            <a href={releases} target="_blank" rel="noopener noreferrer">{t("dl.allVersions")}<Icon name="external" size={12} /></a>
          </p>
        </div>
        <div className="dlp-verify-cmds">
          <CopyLine label="Windows" command="Get-FileHash .\Sklubot-*-win.exe -Algorithm SHA256" />
          <CopyLine label="macOS" command="shasum -a 256 Sklubot-*-mac.dmg" />
          <CopyLine label="Linux" command="sha256sum -c SHA256SUMS.txt --ignore-missing" />
        </div>
      </div>
    </div>
  );
}
