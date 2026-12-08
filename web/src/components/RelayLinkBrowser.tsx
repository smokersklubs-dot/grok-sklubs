/**
 * « Relier cet ordinateur » in a browser on a computer (RelayLink.tsx RelayConnect):
 *  - the one big button opens the desktop app (sklubot://relier, lib/linkMode.ts). The app asks « Laisser tes bots
 *    utiliser cet ordinateur ? » itself, for the account signed in there; the link carries nothing;
 *  - « Je ne l'ai pas encore » downloads it for this system;
 *  - still focused a moment after the click: nothing opened, so the download comes first (« Rien ne s'est ouvert ? »);
 *  - meanwhile the linked devices are re-read, so a computer linked from the app shows up here with a ✓.
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { OPEN_APP_LINK, watchAppOpening } from "../lib/linkMode";
import { DOWNLOAD_PATH } from "../lib/platform";
import { useStore } from "../store";
import type { RelayDevice } from "../types";
import { Icon } from "./Icon";
import { mbOf, type PickedFile } from "./LandingApps";

/** Re-read the devices every few seconds for a while after the click (the person answers « Oui » in the app). */
const POLL_MS = 4000;
const POLL_FOR_MS = 5 * 60_000;

/** The download button for this system (or the downloads page when the server lists no file). */
export function DownloadButton({ file, osName, label, primary }: { file: PickedFile | null; osName: string; label?: "notYet" | "plain" | "install"; primary?: boolean }) {
  const t = useT();
  const text = label === "install"
    ? t("relayLink.oldInstall")
    : file
      ? t(label === "notYet" ? "relayLink.notYet" : "relayLink.download", { os: osName })
      : t(label === "notYet" ? "relayLink.notYetPage" : "relayLink.downloadPage");
  return (
    <a className={`btn ${primary ? "btn-primary relay-big" : "relay-second"}`} href={file?.url ?? DOWNLOAD_PATH} download={file ? file.name : undefined}>
      <Icon name="download" size={16} /> {text}
    </a>
  );
}

export function BrowserOpenApp({ file, osName, devices }: { file: PickedFile | null; osName: string; devices: RelayDevice[] | null }) {
  const t = useT();
  const [tried, setTried] = useState(false);
  const [opened, setOpened] = useState<boolean | null>(null);
  const [linked, setLinked] = useState<RelayDevice | null>(null);
  const known = useRef<Set<string> | null>(null);
  const stopWatch = useRef<(() => void) | null>(null);
  const [pollUntil, setPollUntil] = useState(0);

  useEffect(() => () => stopWatch.current?.(), []);
  // A computer that was not in the list before the click: linked from the app.
  useEffect(() => {
    if (!known.current || !devices || linked) return;
    const fresh = devices.find((d) => d.kind !== "phone" && !known.current!.has(d.id));
    if (fresh) { setLinked(fresh); setPollUntil(0); }
  }, [devices, linked]);
  useEffect(() => {
    if (!pollUntil) return;
    const timer = window.setInterval(() => {
      if (Date.now() > pollUntil) { setPollUntil(0); return; }
      void useStore.getState().loadRelay();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pollUntil]);

  const open = () => {
    if (!known.current) known.current = new Set((devices ?? []).map((d) => d.id));
    setTried(true);
    setOpened(null);
    stopWatch.current?.();
    stopWatch.current = watchAppOpening(window, document, (ok) => setOpened(ok));
    setPollUntil(Date.now() + POLL_FOR_MS);
  };

  if (linked) {
    return <p className="relay-linked relay-done" role="status"><Icon name="check" size={16} /> {t("relayLink.out.linked", { name: linked.name })}</p>;
  }
  return (
    <>
      <p className="muted">{t("relayLink.openText")}</p>
      <div className="relay-actions">
        {/* A plain link: the browser hands sklubot://relier to the app (it may ask first). Nothing else is in it. */}
        <a className={`btn ${opened === false ? "relay-second" : "btn-primary relay-big"}`} href={OPEN_APP_LINK} onClick={open}>
          <Icon name="external" size={16} /> {t("relayLink.openApp")}
        </a>
        {opened !== false && <DownloadButton file={file} osName={osName} label="notYet" />}
      </div>
      {file && opened !== false && <span className="field-hint">{t("relayLink.downloadMeta", { v: file.version, mb: mbOf(file.size) })} · {t("relayLink.afterDownload")}</span>}
      {tried && opened !== false && (
        <p className="relay-progress" role="status">{t(opened ? "relayLink.opened" : "relayLink.opening")}</p>
      )}
      {opened === false && (
        <div className="relay-nothing" role="alert">
          <strong>{t("relayLink.nothingOpened")}</strong>
          <DownloadButton file={file} osName={osName} primary />
          <span className="field-hint">{t("relayLink.afterDownload")}</span>
        </div>
      )}
    </>
  );
}
