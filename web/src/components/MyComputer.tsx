import { readingClient, type Reading } from "../lib/relayReading";
import { ReadingControls, ReadingPicture } from "./RelayReading";
import { AllBotsControlLine } from "./ComputerShare";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { relTime } from "../lib/format";
import type { RelayDevice } from "../types";
import { Icon, Spinner } from "./Icon";
import { ConfirmButton, Empty, ErrorNote, IconButton, Loading, useDialogFocus, useEscape } from "./ui";
import { latestDesktopVersion, RelayConnect, RelayFix, useAppDownloads } from "./RelayLink";
import { useDesktopRelayStatus } from "../lib/desktopRelay";
import { visitorOs } from "../lib/platform";
import { pickFile } from "./LandingApps";
import { RelayGuardPanel } from "./RelayGuardPanel"; import { AndroidUsbPanel } from "./AndroidUsbPanel";

/**
 * The user's own computers, linked with the Sklubot Relais app (docs/RELAIS-PROTOCOLE.md): their state, the live
 * view while a bot controls one, a Stop button, and the pairing screen in Settings → My linked devices.
 */

type ViewState = "connecting" | "idle" | "starting" | "live" | "stopped" | "offline";

/**
 * The relay's frames for one computer, through the server (WebSocket /api/relay/devices/:id/view). Each frame is
 * acknowledged once it is decoded and on screen, so a slow browser slows the relay down instead of piling up frames.
 * Closing (unmount, `enabled` false) tells the server nobody watches any more, and it stops the view.
 */
export function useRelayFrames(deviceId: string, enabled: boolean, botId = "", sessionSince?: number) {
  const [reading, setReading] = useState<Reading | null>(null);
  const reader = useRef<ReturnType<typeof readingClient> | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [view, setView] = useState<ViewState>("connecting");
  const [still, setStill] = useState(true);
  useLayoutEffect(() => {
    setSrc(null); setStill(true); setReading(null); setView("connecting");
    if (!enabled) return;
    let dead = false;
    let ws: WebSocket | null = null;
    let retry: number | undefined;
    const open = () => {
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${scheme}://${location.host}/api/relay/devices/${enc(deviceId)}/view`);
      const sock = ws;
      const local = readingClient(botId, m => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m)); }, state => { if (!dead && sock === ws) setReading(state); });
      reader.current = local;
      let revision = 0, lastShown = 0;
      sock.onmessage = (e: MessageEvent<string>) => {
        if (dead || sock !== ws) return;
        let m: { type?: string; view?: ViewState; seq?: number; data?: string; still?: boolean };
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === "reading") { local.receive(m); return; }
        if (m.type === "status" && m.view) {
          setView(m.view);
          if (m.view !== "live") { setEpoch(n => n + 1); revision++; lastShown = 0; local.reset(); setSrc(null); setStill(true); }
        }
        if (m.type === "frame" && typeof m.data === "string") {
          const url = `data:image/jpeg;base64,${m.data}`;
          const img = new Image();
          const ticket = revision;
          const shown = () => {
            if (dead || sock !== ws || ticket !== revision || sock.readyState !== WebSocket.OPEN) return;
            if (lastShown && (m.seq ?? 0) <= lastShown) return;
            lastShown = m.seq ?? 0;
            if (!m.still && m.seq) local.displayed(m.seq, url, Date.now());
            setSrc(url);
            setStill(!!m.still);
            if (!m.still && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: "ack", seq: m.seq }));
          };
          img.onload = shown;
          img.onerror = () => { if (!dead && ws === sock && ticket === revision) { local.reset(); setSrc(null); setStill(true); } };
          img.src = url;
        }
      };
      sock.onclose = (e) => { if (!dead && sock === ws) { local.reset(); setSrc(null); setStill(true); setView("offline"); if (e.code !== 4401) retry = window.setTimeout(open, 3000); } };
    };
    open();
    return () => { dead = true; reader.current?.reset(); reader.current = null; window.clearTimeout(retry); try { ws?.close(); } catch { /* closed */ } };
  }, [deviceId, enabled, botId, sessionSince]);
  return { src, view, still, reading, epoch, toggle: () => reader.current?.toggle(), toggleVision: () => reader.current?.toggleVision() };
}

const PLATFORM: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux", android: "Android" };
export const platformName = (p: string) => PLATFORM[p] ?? p;
/** A phone (the Sklubot Android app, relay protocol 1.2) or a computer (Sklubot Relais). */
export const deviceIcon = (d: Pick<RelayDevice, "kind">) => (d.kind === "phone" ? "smartphone" : "monitor");

function useStatusText(): (d: RelayDevice) => string {
  const t = useT();
  return (d) => {
    if (d.status === "offline") return d.lastSeenAt ? t("relay.offlineSince", { when: relTime(d.lastSeenAt) }) : t("relay.offline");
    if (d.status === "paused") return t("relay.paused");
    if (d.locked) return t("relay.locked");
    if (d.asking) return t(d.asking.kind === "command" ? "relay.askingCommand" : "relay.askingSession", { bot: d.asking.botName });
    if (d.session) return t("relay.controlledBy", { bot: d.session.botName });
    return t("relay.online");
  };
}

function StatusDot({ d }: { d: RelayDevice }) {
  const tone = d.status !== "online" ? "is-off" : d.locked ? "is-locked" : d.session ? "is-busy" : "is-on";
  return <span className={`relay-dot ${tone}`} aria-hidden="true" />;
}

function StopButton({ d, small = true }: { d: RelayDevice; small?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (!d.session || d.status !== "online") return null;
  const stop = async () => {
    setBusy(true);
    try {
      await api("POST", `/relay/devices/${enc(d.id)}/stop`);
      useStore.getState().showToast(t("relay.stopped", { bot: d.session?.botName ?? "" }));
    } catch (e) {
      useStore.getState().showToast(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={`btn ${small ? "btn-small" : ""} btn-danger relay-stop`} disabled={busy} onClick={() => void stop()} title={t("relay.stopHint")}>
      <Icon name="stop" size={12} /> {t("relay.stop")}
    </button>
  );
}

/** A picture of the computer: live frames while a bot has control and the panel is visible, else the last one seen. */
function Thumb({ d, live }: { d: RelayDevice; live: boolean }) {
  const { src, view } = useRelayFrames(d.id, live, "", d.session?.since);
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (live) return;
    let dead = false;
    let url: string | null = null;
    fetch(`/api/relay/devices/${enc(d.id)}/last`, { credentials: "same-origin" }).then(async (r) => {
      if (dead || r.status !== 200) return;
      url = URL.createObjectURL(await r.blob());
      setLast(url);
    }).catch(() => undefined);
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [d.id, live, d.session?.since]);
  const shown = live ? src : last;
  return (
    <span className={`screen-thumb ${live && view === "live" ? "is-live" : ""}`}>
      {shown ? <img src={shown} alt="" /> : live && view !== "offline" ? <span className="dot-inline dot-pulse" /> : <Icon name={deviceIcon(d)} size={22} />}
    </span>
  );
}

/** True while the browser tab is visible. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/** "My computer" in a bot's details panel. */
export function MyComputerSection() {
  const devices = useStore((s) => s.relay);
  const viewerOpen = useStore((s) => !!s.relayViewerId);
  const { openRelayViewer, openAppSettings } = useStore.getState();
  const tabVisible = useTabVisible();
  const statusText = useStatusText();
  const t = useT();
  if (!devices) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("relay.mine")}</h3>
        <button type="button" className="link" onClick={() => openAppSettings("devices")}>{t("details.manage")}</button>
      </div>
      {devices.length === 0 ? (
        <div className="relay-empty">
          <p className="muted small">{t("relay.noneHint")}</p>
          <button type="button" className="btn btn-small" onClick={() => openAppSettings("devices")}>
            <Icon name="plus" size={14} /> {t("relay.link")}
          </button>
        </div>
      ) : (
        <ul className="list relay-list">
          {devices.map((d) => (
            <li key={d.id} className="screen-card-wrap">
              <button type="button" className="screen-card" onClick={() => openRelayViewer(d.id)} aria-label={t("relay.open", { name: d.name })}>
                <Thumb d={d} live={d.status === "online" && !!d.session && tabVisible && !viewerOpen} />
                <span className="screen-card-text">
                  <span className="list-row-title truncate">{d.name}</span>
                  <span className="list-row-sub truncate"><StatusDot d={d} /> {statusText(d)}</span>
                </span>
              </button>
              <div className="screen-actions" role="group">
                <IconButton icon="expand" size={14} label={t("relay.watch")} onClick={() => openRelayViewer(d.id)} />
              </div>
              {d.session && d.status === "online" && <div className="relay-card-stop"><StopButton d={d} /></div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The computer full size: the live view while a bot has control, with Stop always at hand. */
export function RelayViewer({ deviceId }: { deviceId: string }) {
  const d = useStore((s) => s.relay?.find((x) => x.id === deviceId));
  const close = useStore((s) => s.closeRelayViewer);
  const root = useRef<HTMLDivElement>(null);
  const statusText = useStatusText();
  const t = useT();
  const live = !!d && d.status === "online" && !!d.session;
  const visible = useTabVisible();
  const [query, edit] = useState("");
  const [action, setAction] = useState<HTMLDivElement | null>(null);
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const { src, view, still, reading, epoch, toggle, toggleVision } = useRelayFrames(deviceId, visible && !!d && d.status === "online", live && !d.locked && d.kind !== "phone" ? d.session?.botId : "", d?.session?.since);
  useEffect(() => { if (reading?.state !== "active") edit(""); }, [reading?.state]);
  useEscape(close);
  useDialogFocus(root);
  if (!d) return null;
  const interactive = !!src && visible && live && !still && view === "live" && !d.locked && !d.asking && d.kind === "computer";
  return (
    <div className="viewer relay-viewer" ref={root} role="dialog" aria-modal="true" aria-label={t("relay.viewerTitle", { name: d.name })} tabIndex={-1} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <header className="viewer-bar">
        <span className="logo-tile is-relay" aria-hidden="true"><Icon name={deviceIcon(d)} size={16} /></span>
        <div className="viewer-title">
          <strong>{t("relay.viewerTitle", { name: d.name })}</strong>
          <span>
            {live && view === "live" && !still && <span className="dot-inline dot-live" />}
            {statusText(d)} · {platformName(d.platform)}
          </span>
        </div>
        <div ref={setAction} className="relay-annotation-action" />
        <IconButton icon="close" label={t("common.close")} onClick={close} />
      </header>
      <div ref={setTools} className="relay-annotation-tools" />
      <div className="viewer-stage relay-stage" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        {src && interactive && d.session ? (
          <ReadingPicture key={JSON.stringify([deviceId, d.session.botId, d.session.since, epoch])}
            src={src} alt={t("relay.screenAlt", { name: d.name })} botId={d.session.botId} hosts={{ action, tools }}
            reading={reading?.state === "active" ? reading : undefined} query={query} />
        ) : src ? <img className={`relay-frame ${still || !live ? "is-still" : ""}`} src={src} alt={t("relay.screenAlt", { name: d.name })} /> : null}
        {!live && (
          <div className={`viewer-empty ${src ? "relay-over" : ""}`}>
            <Icon name={d.locked ? "lock" : deviceIcon(d)} size={40} />
            <h3>{d.status === "offline" ? t(d.kind === "phone" ? "relay.phoneOfflineTitle" : "relay.offlineTitle") : d.status === "paused" ? t("relay.paused") : d.locked ? t("relay.locked") : t("relay.noSessionTitle")}</h3>
            <p>{d.status !== "online" ? t(d.kind === "phone" ? "relay.phoneOfflineText" : "relay.offlineText") : d.locked ? t(d.kind === "phone" ? "relay.phoneLockedText" : "relay.lockedText") : t(d.kind === "phone" ? "relay.phoneNoSessionText" : "relay.noSessionText")}</p>
          </div>
        )}
        {live && !src && (
          <div className="viewer-empty">
            {d.kind === "phone" ? <Icon name="smartphone" size={40} /> : <Spinner size={28} />}
            <p>{d.kind === "phone" ? t("relay.phoneNoSessionText") : t("common.connecting")}</p>
          </div>
        )}
      </div>
      {interactive && reading && <ReadingControls reading={reading} toggle={toggle} toggleVision={toggleVision} query={query} edit={edit} />}
      <footer className="viewer-foot">
        <span className="viewer-hint"><Icon name="eye" size={15} /> {t("relay.watchOnly")}</span>
        <StopButton d={d} small={false} />
        <button type="button" className="btn btn-small" onClick={close}>{t("common.close")}</button>
      </footer>
      {live && d.session && (
        <div className="viewer-control-bar is-relay" role="status">
          <span className="dot-inline dot-live" /> {t("relay.controlBar", { bot: d.session.botName, name: d.name })}
        </div>
      )}
    </div>
  );
}

/** Settings → Mes appareils reliés: link this computer (RelayLink.tsx), see the linked ones with their one fix, remove one. */
export function DevicesSection() {
  const devices = useStore((s) => s.relay);
  const statusText = useStatusText();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const here = useDesktopRelayStatus();
  const downloads = useAppDownloads();
  const latest = latestDesktopVersion(downloads);
  const os = visitorOs();
  const update = pickFile(downloads ?? null, os === "windows" || os === "mac" || os === "linux" ? os : null);
  useEffect(() => { void useStore.getState().loadRelay(); }, []);

  const remove = async (d: RelayDevice) => {
    setError(null);
    try {
      await api("DELETE", `/relay/devices/${enc(d.id)}`);
      useStore.setState((s) => ({ relay: s.relay?.filter((x) => x.id !== d.id) ?? null }));
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <>
      <h2>{t("settings.section.devices")}</h2>
      <p className="muted">{t("relay.intro")}</p>
      <RelayConnect devices={devices} status={here} downloads={downloads} os={os} />
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>

      <h3 className="pane-heading">{t("relay.linkedHeading")}</h3>
      {!devices && <Loading />}
      {devices && devices.length === 0 && <Empty icon="monitor" title={t("relay.emptyTitle")}>{t("relay.emptyText")}</Empty>}
      {devices && devices.length > 0 && (
        <ul className="list">
          {devices.map((d) => (
            <li key={d.id} className="page-row relay-row">
              <div className="page-row-head">
                <span className="logo-tile is-relay" aria-hidden="true"><Icon name={deviceIcon(d)} size={16} /></span>
                <div className="list-row-text">
                  <span className="list-row-title">{d.name} <span className="chip chip-quiet">{d.kind === "phone" ? t("relay.phoneChip", { platform: platformName(d.platform) }) : platformName(d.platform)}</span>{here?.deviceId === d.id && <span className="chip">{t("relayLink.thisComputer")}</span>}</span>
                  <span className="list-row-sub"><StatusDot d={d} /> {statusText(d)}{d.appVersion ? ` · ${t("relay.version", { v: d.appVersion })}` : ""} · {t("relay.since", { when: relTime(d.createdAt) })}</span>
                </div>
                <StopButton d={d} />
                <button type="button" className="btn btn-small" onClick={() => useStore.getState().openRelayViewer(d.id)}>{t("relay.watch")}</button>
                <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("relay.remove")} confirmLabel={t("relay.removeConfirm")} busyLabel={t("common.deleting")} onConfirm={() => remove(d)} />
              </div>
              <RelayFix d={d} latest={latest} update={update} thisComputer={here?.deviceId === d.id} />
              {d.kind !== "phone" && (
                <details className="relay-guard-details">
                  <summary><Icon name="shield" size={15} /> {t("relay.guard.title")}</summary>
                  <RelayGuardPanel deviceId={d.id} />
                </details>
              )}
              {d.kind !== "phone" && d.capabilities.includes("android.devices") && (
                <details className="relay-guard-details"><summary><Icon name="smartphone" size={15} /> {t("relay.android.title")}</summary><AndroidUsbPanel deviceId={d.id} /></details>
              )}
            </li>
          ))}
        </ul>
      )}
      <AllBotsControlLine />
      <p className="muted small">{t("relay.privacy")}</p>
    </>
  );
}
