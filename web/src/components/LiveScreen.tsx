import { useEffect, useRef, useState } from "react";
import RFBExport from "@novnc/novnc/lib/rfb.js";
import type { ScreenClient } from "../lib/reconnect";

// The client is published as CommonJS; depending on the bundler its class arrives wrapped once more.
const RFB: typeof RFBExport = (RFBExport as unknown as { default?: typeof RFBExport }).default ?? RFBExport;

/**
 * A bot's Linux screen, streamed live (remote-screen protocol over a WebSocket). In watch mode the
 * server only opens a view-only stream, so nothing typed or clicked here can reach the computer.
 *
 * A tab left in the background for PAUSE_MS closes the stream (no frames are downloaded for nobody) and opens it again
 * when the tab comes back (Page Visibility API, https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API);
 * that pause is quiet: it is not reported as a dropped stream.
 */
const PAUSE_MS = 5000;
// An open socket can stay silent before RFB ServerInit. The existing reconnect hook owns all retries.
const HANDSHAKE_MS = 15_000;

/** True once the page has been hidden for `ms` (false again as soon as it shows). */
function useHiddenFor(ms: number): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const on = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") timer = window.setTimeout(() => setHidden(true), ms);
      else setHidden(false);
    };
    document.addEventListener("visibilitychange", on);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", on); };
  }, [ms]);
  return hidden;
}

export function LiveScreen({ botId, control, label, onConnect, onClose, onClient, onAuthRefused, channel }: {
  botId: string;
  control: boolean;
  label: string;
  onConnect?: () => void;
  onClose?: () => void;
  /** L149: the connected client (paste, Ctrl+Alt+Del, capture), or null once the stream is closed. */
  onClient?: (client: ScreenClient | null) => void;
  /** The screen's password was refused (noVNC docs/API.md: « securityfailure », « credentialsrequired »): lib/screenproblem.ts. */
  onAuthRefused?: () => void;
  /** Development only (the gallery's fake screen, dev/fakeVnc.ts): a raw channel instead of the server's WebSocket. */
  channel?: () => object;
}) {
  const box = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onConnect, onClose, onClient, onAuthRefused });
  handlers.current = { onConnect, onClose, onClient, onAuthRefused };
  const makeChannel = useRef(channel);
  const paused = useHiddenFor(PAUSE_MS);

  useEffect(() => {
    if (!box.current || paused) return;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const url = `${scheme}://${location.host}/api/bots/${encodeURIComponent(botId)}/vnc?mode=${control ? "control" : "watch"}`;
    let rfb: RFBExport;
    try {
      rfb = new RFB(box.current, makeChannel.current?.() ?? url, { wsProtocols: ["binary"], shared: true });
    } catch (err) {
      console.error("live screen", err);
      // Parent effects reset the retry budget on mount. Report synchronous failures after that reset,
      // and ignore a discarded StrictMode mount.
      const failed = window.setTimeout(() => handlers.current.onClose?.(), 0);
      return () => window.clearTimeout(failed);
    }
    rfb.scaleViewport = true;
    rfb.resizeSession = false;
    rfb.viewOnly = !control;
    rfb.focusOnClick = control;
    rfb.background = "transparent";
    let gone = false;
    const finish = (reason: "timeout" | "disconnect" | "refused" | "dispose") => {
      // Mark this attempt terminal before disconnect(): its callback can be synchronous or
      // arrive after a new mode, bot or stream has already replaced this one.
      if (gone) return;
      gone = true;
      window.clearTimeout(deadline);
      handlers.current.onClient?.(null);
      if (reason !== "disconnect") {
        try { rfb.disconnect(); } catch { /* already closed */ }
      }
      if (reason === "dispose") return;
      if (reason === "refused" && handlers.current.onAuthRefused) handlers.current.onAuthRefused();
      else handlers.current.onClose?.();
    };
    const deadline = window.setTimeout(() => finish("timeout"), HANDSHAKE_MS);
    rfb.addEventListener("connect", () => {
      if (gone) return;
      window.clearTimeout(deadline);
      handlers.current.onClient?.(rfb);
      handlers.current.onConnect?.();
      if (control) rfb.focus();
    });
    rfb.addEventListener("securityfailure", () => finish("refused"));
    rfb.addEventListener("credentialsrequired", () => finish("refused"));
    rfb.addEventListener("disconnect", () => finish("disconnect"));
    // noVNC skips a resize back to the size its box had when the picture last changed size (RFB._clientHasExpectedSize,
    // lib/rfb.js), so full screen → page → full screen again left the picture small. Setting scaleViewport again redraws it
    // at the box's size (the setter calls _updateScale), once per frame at most.
    let raf = 0;
    const rescale = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!gone) rfb.scaleViewport = true; }); });
    rescale.observe(box.current);
    return () => { rescale.disconnect(); cancelAnimationFrame(raf); finish("dispose"); };
  }, [botId, control, paused]);

  return <div className={`live-screen ${control ? "is-control" : ""}`} ref={box} role="img" aria-label={label} />;
}
