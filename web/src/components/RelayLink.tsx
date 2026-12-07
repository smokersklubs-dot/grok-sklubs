/**
 * « Relier cet ordinateur » in Settings → Mes appareils reliés, made for people who are not technical:
 *  - inside the Sklubot desktop app: one button, « Oui, relier cet ordinateur ». The app asks on the computer itself
 *    (native dialog) and the page confirms the code it gets, for this account (lib/desktopRelay.ts). No address, no code.
 *  - in a browser on a computer: one big button for the detected system (the same files as /telecharger, LandingApps
 *    pickFile), and three short steps: install, open, sign in → it links itself. Other systems behind « Autre système ».
 *  - on a phone: where to do it, and the Android phone steps, folded.
 * The 8-character code stays as the fallback, folded: « Le code ne s'est pas relié tout seul ? Tape-le ici ».
 * Every failure has its own sentence and one way out (RelayOutcome, RelayFix); nothing is a dead end.
 */
import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../api";
import { useT, type Key } from "../i18n";
import { confirmCode, desktopRelay, linkThisComputer, type DesktopRelayStatus, type LinkOutcome } from "../lib/desktopRelay";
import { DOWNLOAD_PATH, type Os } from "../lib/platform";
import { useStore } from "../store";
import type { AppDownloads, RelayDevice, RelayDownloads } from "../types";
import { Icon, Spinner } from "./Icon";
import { mbOf, pickFile, type PickedFile } from "./LandingApps";
import "../styles/relaylink.css";

const OS_NAME: Record<"windows" | "mac" | "linux", string> = { windows: "Windows", mac: "macOS", linux: "Linux" };
const isComputerOs = (os: Os | null): os is "windows" | "mac" | "linux" => os === "windows" || os === "mac" || os === "linux";
/** Sklubot Android app (its WebView adds this to the user agent): it can open its own phone-relay screen. */
const inAndroidApp = () => typeof navigator !== "undefined" && /SklubotAndroid\//.test(navigator.userAgent);

/** "1.10.2" vs "1.9.0": negative when a is older. Anything unreadable counts as equal (no false alarm). */
export function compareVersions(a: string, b: string): number {
  const pa = /^(\d+)\.(\d+)\.(\d+)/.exec(a ?? "");
  const pb = /^(\d+)\.(\d+)\.(\d+)/.exec(b ?? "");
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i]);
  return 0;
}

/** GET /api/downloads (public): the newest desktop build of each kind, with its version. */
export function useAppDownloads(): AppDownloads | null | undefined {
  const [data, setData] = useState<AppDownloads | null | undefined>(undefined);
  useEffect(() => { api<AppDownloads>("GET", "/downloads").then(setData, () => setData(null)); }, []);
  return data;
}
/** The newest desktop app version this server offers, to tell a computer its app is old. */
export const latestDesktopVersion = (d: AppDownloads | null | undefined): string | null =>
  (d?.desktop ?? []).reduce<string | null>((best, f) => (!best || compareVersions(f.version, best) > 0 ? f.version : best), null);

/** The sentence and the one way out for how a link attempt ended. */
export function RelayOutcome({ outcome, manual, onRetry, update }: { outcome: LinkOutcome | null; manual?: boolean; onRetry?: () => void; update?: PickedFile | null }) {
  const t = useT();
  if (!outcome || outcome.kind === "no_app") return null;
  if (outcome.kind === "linked") {
    return <p className="relay-linked" role="status"><Icon name="check" size={14} /> {t("relayLink.out.linked", { name: outcome.device.name })}</p>;
  }
  const text: Record<Exclude<LinkOutcome["kind"], "linked" | "no_app" | "error">, Key> = {
    later: "relayLink.out.later",
    busy: "relayLink.out.busy",
    already: "relayLink.out.already",
    outdated: "relayLink.out.outdated",
    unreachable: "relayLink.out.unreachable",
    expired: manual ? "relayLink.out.expiredCode" : "relayLink.out.expiredApp",
    throttled: "relayLink.out.throttled",
  };
  const soft = outcome.kind === "later" || outcome.kind === "already";
  const retry = onRetry && (outcome.kind === "unreachable" || outcome.kind === "busy" || outcome.kind === "error" || (outcome.kind === "expired" && !manual));
  return (
    <div className={`relay-outcome ${soft ? "is-soft" : ""}`} role={soft ? "status" : "alert"}>
      <Icon name={soft ? "info" : "alert"} size={16} />
      <span>{outcome.kind === "error" ? outcome.message : t(text[outcome.kind])}</span>
      {retry && <button type="button" className="btn btn-small" onClick={onRetry}>{t("relayLink.retry")}</button>}
      {outcome.kind === "outdated" && <a className="btn btn-small" href={update?.url ?? DOWNLOAD_PATH} download={update ? update.name : undefined}><Icon name="download" size={13} /> {t("relayLink.updateBtn")}</a>}
    </div>
  );
}

/** One obvious fix for a linked device that cannot be used right now (locked, paused, offline, old app). */
export function RelayFix({ d, latest, update, thisComputer }: { d: RelayDevice; latest: string | null; update: PickedFile | null; thisComputer: boolean }) {
  const t = useT();
  const open = thisComputer ? desktopRelay() : undefined;
  let key: Key | null = null;
  let panel = false;
  if (d.kind !== "phone") {
    if (d.status === "online" && d.locked) { key = "relayLink.fix.locked"; panel = true; }
    else if (d.status === "paused") { key = "relayLink.fix.paused"; panel = true; }
    else if (d.status === "offline") key = "relayLink.fix.offline";
  } else if (d.status !== "online") key = "relay.phoneOfflineText";
  else if (d.locked) key = "relay.phoneLockedText";
  const old = d.kind !== "phone" && !!latest && !!d.appVersion && compareVersions(d.appVersion, latest) < 0;
  if (!key && !old) return null;
  return (
    <div className="relay-fix">
      <Icon name="wrench" size={14} />
      <span>
        <strong>{t("relayLink.fix.label")}</strong> {key ? t(key) : t("relayLink.fix.update", { v: latest ?? "" })}
      </span>
      {key && panel && open && <button type="button" className="btn btn-small" onClick={() => open.openPanel()}>{t("relayLink.fix.openPanel")}</button>}
      {!key && old && <a className="btn btn-small" href={update?.url ?? DOWNLOAD_PATH} download={update ? update.name : undefined}><Icon name="download" size={13} /> {t("relayLink.updateBtn")}</a>}
    </div>
  );
}

/** Inside the desktop app: this computer, linked or not, and the one button. */
export function InAppLink({ status, devices, update, onLinked }: { status: DesktopRelayStatus | null; devices: RelayDevice[] | null; update: PickedFile | null; onLinked?: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<LinkOutcome | null>(null);
  if (!status) return <div className="relay-hero"><Spinner size={18} /></div>;
  const mine = !!status.deviceId && !!devices?.some((d) => d.id === status.deviceId);
  const otherAccount = status.linked && devices !== null && !mine;
  const go = async (relink: boolean) => {
    setBusy(true);
    setOutcome(null);
    const r = await linkThisComputer({ relink });
    setBusy(false);
    setOutcome(r);
    if (r.kind === "linked") onLinked?.();
  };
  if (status.linked && mine && outcome?.kind !== "linked") {
    return <p className="relay-linked relay-this" role="status"><Icon name="check" size={14} /> {t("relayLink.thisLinked")}</p>;
  }
  const relink = otherAccount || status.elsewhere;
  return (
    <div className="relay-hero">
      <span className="relay-hero-icon" aria-hidden="true"><Icon name="monitor" size={22} /></span>
      <div className="relay-hero-body">
        <h3 className="relay-hero-title">{relink ? t(status.elsewhere ? "relayLink.otherServer" : "relayLink.otherAccount") : t("relayLink.appTitle")}</h3>
        {!relink && <p className="muted">{t("relayLink.appText")}</p>}
        {status.status === "outdated" ? (
          <RelayOutcome outcome={{ kind: "outdated" }} update={update} />
        ) : (
          <button type="button" className="btn btn-primary relay-big" disabled={busy} onClick={() => void go(relink)}>
            {busy ? <><Spinner size={14} /> {t("relayLink.asking")}</> : <><Icon name="check" size={16} /> {t(relink ? "relayLink.relinkHere" : "relayLink.appYes")}</>}
          </button>
        )}
        <RelayOutcome outcome={outcome} onRetry={() => void go(relink)} update={update} />
      </div>
    </div>
  );
}

/** In a browser on a computer: the one download for this system, three short steps, the other systems folded. */
export function BrowserLink({ os, file, others }: { os: Os | null; file: PickedFile | null; others: OtherFiles }) {
  const t = useT();
  const computer = isComputerOs(os);
  return (
    <div className="relay-hero">
      <span className="relay-hero-icon" aria-hidden="true"><Icon name={computer ? "monitor" : "smartphone"} size={22} /></span>
      <div className="relay-hero-body">
        <h3 className="relay-hero-title">{t("relayLink.browserTitle")}</h3>
        {computer ? (
          <>
            <a className="btn btn-primary relay-big" href={file?.url ?? DOWNLOAD_PATH} download={file ? file.name : undefined}>
              <Icon name="download" size={16} /> {file ? t("relayLink.download", { os: OS_NAME[os] }) : t("relayLink.downloadPage")}
            </a>
            {file && <span className="field-hint">{t("relayLink.downloadMeta", { v: file.version, mb: mbOf(file.size) })}</span>}
            <ol className="relay-steps">
              <li>{t("relayLink.step1")}</li>
              <li>{t("relayLink.step2")}</li>
              <li>{t("relayLink.step3")}</li>
            </ol>
            <p className="muted small">{t("relayLink.already")}</p>
          </>
        ) : (
          <p className="muted">{t("relayLink.phoneHint")}</p>
        )}
        <OtherSystems others={others} open={!computer} />
      </div>
    </div>
  );
}

export interface OtherFiles { files: RelayDownloads["files"]; releasesUrl: string | null; skip: string | null }
const KIND: Record<string, Key> = { exe: "relay.kind.exe", zip: "relay.kind.zip", deb: "relay.kind.deb", appimage: "relay.kind.appimage", dmg: "relay.kind.dmg" };

/** « Autre système »: every other file, and the releases page. */
function OtherSystems({ others, open }: { others: OtherFiles; open: boolean }) {
  const t = useT();
  const files = others.files.filter((f) => f.url !== others.skip);
  if (!files.length && !others.releasesUrl) return null;
  return (
    <details className="relay-other" open={open || undefined}>
      <summary>{t("relayLink.otherOs")}</summary>
      <span className="relay-downloads">
        {files.map((f) => {
          const k = /\.(exe|zip|deb|AppImage|dmg)$/i.exec(f.name)?.[1].toLowerCase();
          return (
            <a key={f.name} className="chip chip-link" href={f.url} download>
              <Icon name="download" size={12} /> {t(`relay.platform.${f.platform}` as Key)}{k && KIND[k] ? <span className="muted"> · {t(KIND[k])}</span> : null}
            </a>
          );
        })}
        {others.releasesUrl && <a className="chip chip-link" href={others.releasesUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} /> {t("relay.releases")}</a>}
      </span>
    </details>
  );
}

/** The 8-character code, typed by hand: the fallback for the computer, and the way for an Android phone. */
export function CodeForm({ onLinked }: { onLinked?: (d: RelayDevice) => void }) {
  const t = useT();
  const id = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<LinkOutcome | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setOutcome(null);
    const r = await confirmCode(code);
    setBusy(false);
    setOutcome(r);
    if (r.kind === "linked") { setCode(""); onLinked?.(r.device); }
  };
  return (
    <>
      <form className="relay-code-form" onSubmit={(e) => void submit(e)}>
        <label className="sr-only" htmlFor={id}>{t("relay.codeLabel")}</label>
        <input id={id} className="input relay-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX" maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        <button type="submit" className="btn" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length < 8}>{t(busy ? "relay.linking" : "relay.linkBtn")}</button>
      </form>
      <RelayOutcome outcome={outcome} manual />
    </>
  );
}

/** The whole « Relier » block of Settings → Mes appareils reliés (inApp: shown inside the desktop app). */
export function RelayConnect({ devices, status, downloads, os, inApp }: { devices: RelayDevice[] | null; status: DesktopRelayStatus | null; downloads: AppDownloads | null | undefined; os: Os | null; inApp: boolean }) {
  const t = useT();
  const relayDownloads = useStore((s) => s.relayDownloads);
  const file = pickFile(downloads ?? null, isComputerOs(os) ? os : null);
  const others: OtherFiles = { files: relayDownloads?.files ?? (downloads?.desktop ?? []).map((f) => ({ name: f.name, url: f.url, platform: f.os, size: f.size })), releasesUrl: relayDownloads?.releasesUrl ?? downloads?.releasesUrl ?? null, skip: file?.url ?? null };
  return (
    <section className="relay-pair" aria-label={t("relay.link")}>
      {inApp ? <InAppLink status={status} devices={devices} update={file} /> : <BrowserLink os={os} file={file} others={others} />}
      <details className="relay-fallback">
        <summary>{t("relayLink.fallback")}</summary>
        <p className="field-hint">{t("relayLink.fallbackHint")}</p>
        <CodeForm />
      </details>
      <details className="relay-fallback">
        <summary>{t("relayLink.phoneTitle")}</summary>
        <ol className="relay-steps">
          <li>{t("relayLink.phone1")}</li>
          <li>{t("relayLink.phone2")}</li>
          <li>{t("relayLink.phone3")}</li>
        </ol>
        {inAndroidApp() ? <a className="btn btn-small" href="sklubot://relay">{t("relay.phoneOpen")}</a> : <CodeForm />}
        <p className="field-hint">{t("relayLink.phoneNote")}</p>
      </details>
    </section>
  );
}
