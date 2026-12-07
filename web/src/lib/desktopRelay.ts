/**
 * « Relier cet ordinateur » from inside the Sklubot desktop app (companion/src/main/auto-link.js).
 *
 * The app adds `window.sklubotDesktop.relay` to this page when it shows it in its own window. `link()` makes the app
 * ask the person at the computer, in a native dialog of the app that this page cannot answer: « Laisser tes bots
 * utiliser cet ordinateur ? » Oui / Plus tard. Only after « Oui » does it resolve with a one-time pairing code (valid
 * 10 minutes), which this page — signed in to the account — confirms through POST /api/relay/pairings, in the body.
 * The computer is so linked to this account; the code never goes in an address and the device token never reaches
 * this page. In a browser the bridge is absent and everything here does nothing.
 */
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errText } from "../api";
import { t } from "../i18n";
import { useStore } from "../store";
import type { RelayDevice } from "../types";
import { desktopApp } from "./desktop";
import { requestLinkHere } from "./linkRequest";

/** What the app tells this page about the computer it runs on (never a token, never a code). */
export interface DesktopRelayStatus {
  /** Linked to the server shown in the window. */
  linked: boolean;
  sameServer: boolean;
  /** Linked to another Sklubot server. */
  elsewhere: boolean;
  /** This computer's device id on this server, when linked: absent from this account's list = another account. */
  deviceId: string | null;
  /** The relay connection: online, connecting, pairing, waiting, paused, unauthorized, outdated, replaced, idle. */
  status: string;
  version: string;
}
type LinkReason = "already" | "later" | "busy" | "no_server" | "outdated" | "unreachable";
export interface DesktopRelayBridge {
  status(): Promise<DesktopRelayStatus | null>;
  link(o?: { auto?: boolean; relink?: boolean }): Promise<{ ok: true; code: string } | { ok: false; reason: LinkReason }>;
  openPanel(): void;
  /** « Relier cet ordinateur… » asked from the app's menu, its tray or a sklubot://relier link: true once per request
   *  (1.2.0 builds made before these two calls do not have them). Carries nothing. */
  takeLinkRequest?(): Promise<boolean>;
  onLinkRequest?(cb: () => void): void;
}

/** The bridge, only in the desktop app (older versions of the app do not have it). */
export const desktopRelay = (): DesktopRelayBridge | undefined => {
  const r = (desktopApp() as { relay?: DesktopRelayBridge } | undefined)?.relay;
  return r && typeof r.link === "function" && typeof r.status === "function" ? r : undefined;
};

/** How a link attempt ended, each with its own remedy on the page. */
export type LinkOutcome =
  | { kind: "linked"; device: RelayDevice }
  | { kind: "later" | "busy" | "already" | "outdated" | "unreachable" | "expired" | "throttled" | "no_app" }
  | { kind: "error"; message: string };

/** The code the person sees on a computer, typed by hand (the fallback), or given by the app: confirmed the same way. */
export async function confirmCode(code: string): Promise<LinkOutcome> {
  try {
    const r = await api<{ device: RelayDevice }>("POST", "/relay/pairings", { code });
    void useStore.getState().loadRelay();
    return { kind: "linked", device: r.device };
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return { kind: "expired" };
    if (e instanceof ApiError && e.status === 429) return { kind: "throttled" };
    return { kind: "error", message: errText(e) };
  }
}

/** Asks the app (native « Oui / Plus tard » on the computer), then confirms its code for this account. */
export async function linkThisComputer(o: { auto?: boolean; relink?: boolean } = {}, onPhase?: (p: "asking" | "linking") => void): Promise<LinkOutcome> {
  const bridge = desktopRelay();
  if (!bridge) return { kind: "no_app" };
  let r: Awaited<ReturnType<DesktopRelayBridge["link"]>>;
  onPhase?.("asking");
  try {
    r = await bridge.link({ auto: o.auto, relink: o.relink });
  } catch {
    return { kind: "busy" };
  }
  if (!r.ok) return { kind: r.reason === "no_server" ? "unreachable" : r.reason };
  onPhase?.("linking");
  return confirmCode(r.code);
}

/** The app's view of this computer, refreshed every few seconds while shown; null in a browser or an older app. */
export function useDesktopRelayStatus(refreshKey = 0): DesktopRelayStatus | null {
  const [status, setStatus] = useState<DesktopRelayStatus | null>(null);
  useEffect(() => {
    const bridge = desktopRelay();
    if (!bridge) return;
    let alive = true;
    const read = () => bridge.status().then((s) => { if (alive) setStatus(s ?? null); }, () => undefined);
    read();
    const timer = window.setInterval(read, 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [refreshKey]);
  return status;
}

/** The toast for an outcome of the automatic offer (only the ones worth saying). */
function offerToast(o: LinkOutcome): void {
  const s = useStore.getState();
  const open = { label: t("relayLink.openDevices"), run: () => s.openAppSettings("devices") };
  if (o.kind === "linked") s.showToast(t("relayLink.linkedToast"));
  else if (o.kind === "expired" || o.kind === "unreachable" || o.kind === "outdated" || o.kind === "error") s.showToast(t("relayLink.failedToast"), open);
}

/**
 * Signed in inside the desktop app, on a computer that is not linked yet: offer once to link it. The app shows the
 * question itself (native dialog, « Plus tard » remembered for a week); nothing happens in a browser.
 */
export function useDesktopRelayOffer(): void {
  const signedIn = useStore((s) => s.boot === "ready");
  const done = useRef(false);
  // « Relier cet ordinateur… » from the app's menu, its tray or a sklubot://relier link: open « Mes appareils
  // reliés », whose button then asks (RelayLink.tsx InAppLink). Waiting since before sign-in: asked right after it.
  useEffect(() => {
    if (!signedIn) return;
    const bridge = desktopRelay();
    if (!bridge?.takeLinkRequest) return;
    let alive = true;
    const take = () => {
      void bridge.takeLinkRequest?.().then((yes) => {
        if (!alive || !yes) return;
        done.current = true; // no automatic offer on top of it
        requestLinkHere();
        useStore.getState().openAppSettings("devices");
      }, () => undefined);
    };
    bridge.onLinkRequest?.(take);
    take();
    return () => { alive = false; };
  }, [signedIn]);
  useEffect(() => {
    if (!signedIn || done.current) return;
    const bridge = desktopRelay();
    if (!bridge) return;
    // A moment after sign-in, so the page is on screen behind the question.
    const timer = window.setTimeout(() => {
      if (done.current) return;
      done.current = true;
      void bridge.status().then((st) => {
        if (!st || st.linked || st.elsewhere) return;
        void linkThisComputer({ auto: true }).then(offerToast);
      }, () => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [signedIn]);
}
