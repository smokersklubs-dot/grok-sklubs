/**
 * The bot's screen on a phone, for looking at and for the browser tests (web/scripts/touch-screen.test.mjs): the real
 * large view (ComputerViewer.tsx with its touch layer, TouchScreen.tsx) over a fake remote computer — the real noVNC
 * client talking to an RFB server in the page (fakeVnc.ts) — or to a real bot desktop when the test sets
 * window.__sklubotRealScreen to a WebSocket bridged to one —, or the screenshot mode on the gallery's drawn screen.
 *
 *   ?dev=gallery&section=ecran&viewer=live           watching the live screen
 *   &viewer=live&control=1                           driving it
 *   &viewer=shot&control=1                           the screenshot mode (a computer without a live stream)
 *
 * The server calls the view makes (take control, hand back, screenshot-mode input, health) are answered here and logged
 * on window.__viewerCalls. Development only.
 */
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { ComputerViewer } from "../components/ComputerViewer";
import { createFakeVnc } from "./fakeVnc";
import { chatBot } from "./GalleryChat";
import { GALLERY_BOT_ID, type FixtureOptions } from "./fixtures";
import type { ComputerState } from "../types";

declare global {
  interface Window { __viewerCalls?: { method: string; path: string; body: unknown }[]; __sklubotFakeScreen?: () => object; /** The answer to /desktop/fit (a test of an older computer). */ __fitAnswer?: object }
}

export function GalleryTouch({ o, mode }: { o: FixtureOptions; mode: "live" | "shot" }) {
  const [ready, setReady] = useState(false);
  const control = new URLSearchParams(location.search).get("control") === "1";
  const shown = useStore((s) => s.viewerBotId); // « Fermer » closes the view, as in the app (App.tsx)
  useEffect(() => {
    window.__viewerCalls = [];
    // A real screen server for the real-computer test: a WebSocket address bridged to a bot desktop container.
    const real = (window as Window & { __sklubotRealScreen?: string }).__sklubotRealScreen;
    if (mode === "live") window.__sklubotFakeScreen = real ? () => new WebSocket(real, ["binary"]) : createFakeVnc;
    const inner = window.fetch;
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const method = (init?.method ?? "GET").toUpperCase();
      const path = url.pathname.replace(/^\/api/, "");
      const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (/\/desktop\/(control|handback|fit|sleep|wake)$|\/screen\/input$|\/teach$|^\/health$/.test(path)) {
        window.__viewerCalls!.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (path.endsWith("/teach")) return ok({ recording: null });
        if (path.endsWith("/desktop/control")) return ok({ ok: true, epoch: 1 });
        if (path.endsWith("/desktop/fit") && window.__fitAnswer) return ok(window.__fitAnswer);
        return ok({ ok: true, status: "ok" });
      }
      return inner(input, init);
    };
    const computer: ComputerState = { kind: mode === "live" ? "linux" : "browser", browser: true, desktops: [{ botId: GALLERY_BOT_ID, open: true, url: "https://exemple.test/formulaire", lastUsedAt: Date.now() }], maxDesktops: 4 };
    useStore.setState({ bots: { [GALLERY_BOT_ID]: chatBot(o) }, computer, viewerBotId: GALLERY_BOT_ID, viewerControl: control });
    setReady(true);
    return () => { window.fetch = inner; delete window.__sklubotFakeScreen; };
  }, [mode, control, o]);
  return ready && shown ? <ComputerViewer botId={GALLERY_BOT_ID} /> : null;
}
