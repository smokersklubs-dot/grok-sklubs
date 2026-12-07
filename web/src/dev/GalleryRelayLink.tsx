/**
 * Gallery « relais », « Mes appareils reliés » (MyComputer.tsx DevicesSection, RelayLink.tsx) on the real page, fed by
 * the fake API (relayLinkFixtures.ts): four linked devices, each with its one fix (old app, paused, offline, phone).
 *
 *   ?dev=gallery&section=relais&os=windows            a browser on Windows: one download, three steps
 *   …&os=android                                      a phone: where to do it
 *   …&desk=unlinked|other|linked|outdated             inside the desktop app (a fake window.sklubotDesktop.relay)
 *   …&desk=old                                        inside an older desktop app (1.1.1: window.sklubotDesktop, no relay)
 *   …&deskanswer=yes|later|unreachable                what the fake app answers to « Relier cet ordinateur »
 *   …&deskrequest=1                                   the app's menu « Relier cet ordinateur… » was just clicked
 * Development only.
 */
import { useEffect } from "react";
import { DevicesSection } from "../components/MyComputer";
import { RelayOutcome } from "../components/RelayLink";
import { ClaudeConnectGuide } from "../components/ClaudeConnectGuide";
import type { DesktopRelayBridge, DesktopRelayStatus } from "../lib/desktopRelay";
import { requestLinkHere } from "../lib/linkRequest";
import { useStore } from "../store";

const params = () => new URLSearchParams(window.location.search);

/** A stand-in for the desktop app's bridge (companion/src/preload/web-preload.js), from the address. */
function installFakeDesk(): void {
  const desk = params().get("desk");
  if (!desk || (window.sklubotDesktop as unknown as { relay?: unknown })?.relay) return;
  if (desk === "old") {
    window.sklubotDesktop = { isDesktop: true, platform: "win32", setBadge: () => undefined, focus: () => undefined };
    return;
  }
  let request = params().get("deskrequest") === "1";
  const answer = params().get("deskanswer") ?? "yes";
  let status: DesktopRelayStatus = {
    linked: desk === "linked" || desk === "other",
    sameServer: desk !== "elsewhere",
    elsewhere: desk === "elsewhere",
    deviceId: desk === "linked" ? "dev_g1" : desk === "other" ? "dev_other_account" : null,
    status: desk === "outdated" ? "outdated" : desk === "unlinked" ? "idle" : "online",
    version: "1.2.0",
  };
  const relay: DesktopRelayBridge = {
    status: async () => status,
    link: async () => {
      await new Promise((r) => setTimeout(r, 600));
      if (answer === "later") return { ok: false, reason: "later" };
      if (answer === "unreachable") return { ok: false, reason: "unreachable" };
      status = { ...status, linked: true, deviceId: "dev_g1", status: "online" };
      return { ok: true, code: "ABCD-EFGH" };
    },
    openPanel: () => undefined,
    takeLinkRequest: async () => { const r = request; request = false; return r; },
    onLinkRequest: () => undefined,
  };
  window.sklubotDesktop = { isDesktop: true, platform: "win32", setBadge: () => undefined, focus: () => undefined, relay } as unknown as Window["sklubotDesktop"];
}
installFakeDesk();

export function GalleryRelayLink() {
  useEffect(() => {
    void useStore.getState().loadRelay();
    // What lib/desktopRelay.ts does when the app says its menu was clicked (MainApp is not mounted in the gallery).
    if (params().get("deskrequest") === "1") requestLinkHere();
  }, []);
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 760 }}>
      <div className="gallery-page is-auto app-settings-pane"><DevicesSection /></div>
      <div className="gallery-page is-auto" style={{ display: "grid", gap: 8 }}>
        <RelayOutcome outcome={{ kind: "expired" }} onRetry={() => undefined} />
        <RelayOutcome outcome={{ kind: "expired" }} manual />
        <RelayOutcome outcome={{ kind: "unreachable" }} onRetry={() => undefined} />
        <RelayOutcome outcome={{ kind: "outdated" }} />
        <RelayOutcome outcome={{ kind: "busy" }} onRetry={() => undefined} />
        <RelayOutcome outcome={{ kind: "throttled" }} />
        <RelayOutcome outcome={{ kind: "later" }} />
      </div>
    </div>
  );
}

/** « Piloter mes bots depuis Claude Code » right after « Créer mon accès » (the token shown once is a sample). */
export function GalleryClaudeGuide() {
  return (
    <div className="gallery-page is-auto app-settings-pane" style={{ maxWidth: 760 }}>
      <ClaudeConnectGuide secret="sk-team-EXEMPLE-pas-un-vrai-jeton-0000000000000" onCopy={() => undefined} lastUsedAt={null} />
    </div>
  );
}
