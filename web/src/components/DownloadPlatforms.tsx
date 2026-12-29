/**
 * The download page's shared parts (DownloadPage.tsx, components/download/*): a command to copy, release links, the
 * iPhone home-screen steps, the other ways to install, and every file in one table with how to check a file.
 * All from GET /api/downloads (lib/downloads.ts): a system without a file says so and offers Ollobu online instead,
 * never a button that leads nowhere. iPhone and iPad have no app: the card says so and gives the home-screen steps.
 */
import { useState } from "react";
import { useT, type Key } from "../i18n";
import type { AppDownloads, InstallMethod } from "../types";
import { allFiles, mbOf, type OfferedFile } from "../lib/downloads";
import { Icon, type IconName } from "./Icon";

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

export function OtherWays({ methods }: { methods: InstallMethod[] }) {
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

/** Every file in one table (rows stack into cards on a phone), then how to check one against SHA256SUMS.txt. */
export function FileTable({ data, releases }: { data: AppDownloads | null | undefined; releases: string }) {
  const t = useT();
  const files = allFiles(data);
  const sums = [...new Set(files.map((f) => f.sha256Url).filter((u): u is string => !!u))];
  const windowsFile = files.find((f) => /^(?:Ollobu|Sklubot)-\d+\.\d+\.\d+-win\.exe$/.test(f.name))?.name;
  const macFile = files.find((f) => /^(?:Ollobu|Sklubot)-\d+\.\d+\.\d+-mac\.dmg$/.test(f.name))?.name;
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
          <CopyLine label="Windows" command={`Get-FileHash .\\${windowsFile ?? "Ollobu-*-win.exe"} -Algorithm SHA256`} />
          <CopyLine label="macOS" command={`shasum -a 256 ${macFile ?? "Ollobu-*-mac.dmg"}`} />
          <CopyLine label="Linux" command="sha256sum -c SHA256SUMS.txt --ignore-missing" />
        </div>
      </div>
    </div>
  );
}
