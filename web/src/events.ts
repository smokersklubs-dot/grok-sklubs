import { useStore } from "./store";
import type { ServerEvent } from "./types";
import { startAnnouncements, useAnnouncements } from "./lib/announcements";
import { handleExtensionEvent } from "./lib/livedocEvents";
import { noteLiveForScreen } from "./lib/autoscreen";
import { botCardsChanged } from "./lib/botcards";
import { handleArtifactDataEvent } from "./lib/artifactLive";

/**
 * One server-sent event stream for the whole app.
 * Reconnects with a backoff of 1 s doubling up to 15 s, and re-syncs state after every reconnect.
 */
let source: EventSource | null = null;
let retryTimer: number | undefined;
let delay = 1000;
let connectedBefore = false;
let listening = false;
/** When the stream last spoke (any event, the server's 20 s `ping` included): a silent stream is a dead one (watchdog). */
let lastEventAt = 0;
let watchdog: number | undefined;
/** The server pings after 20 s of silence (server/src/routes.ts); 45 s without a word means a half-open connection. */
const STALE_MS = 45_000;
/** Views that watch the raw stream (the constellation's travelling dots): called after the store has the event. */
const watchers = new Set<(ev: ServerEvent) => void>();
export function onServerEvent(fn: (ev: ServerEvent) => void): () => void {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}

function open(): void {
  window.clearTimeout(retryTimer);
  source?.close();
  const es = new EventSource("/api/events");
  source = es;
  lastEventAt = Date.now(); // each attempt gets the full delay before the watchdog gives up on it

  es.onopen = () => {
    if (source !== es) return;
    lastEventAt = Date.now();
    useStore.setState({ online: true });
    if (connectedBefore) { useStore.getState().resync(); void useAnnouncements.getState().load(); botCardsChanged(); }
    else {
      // Events sent between the first load and this first connection are lost: read the open chat and the live state again.
      const s = useStore.getState();
      void s.loadBots().catch(() => undefined);
      if (s.selectedId) void s.loadRows(s.selectedId, true);
    }
    connectedBefore = true;
  };

  es.onmessage = (msg: MessageEvent<string>) => {
    if (source !== es) return;
    lastEventAt = Date.now();
    let ev: ServerEvent;
    try {
      ev = JSON.parse(msg.data) as ServerEvent;
    } catch {
      return;
    }
    if (!ev || typeof ev !== "object") return;
    if (ev.type === "hello") delay = 1000;
    dispatchServerEvent(ev);
  };

  es.onerror = () => {
    if (source !== es) return;
    es.close();
    source = null;
    useStore.setState({ online: false });
    if (useStore.getState().boot !== "ready") return;
    retryTimer = window.setTimeout(open, delay);
    delay = Math.min(delay * 2, 15_000);
  };
}

/** One event from the server into the app: the store, then the views watching the stream (also the dev gallery's tests). */
export function dispatchServerEvent(ev: ServerEvent): void {
  if (ev.type === "hello" || ev.type === "ping") return;
  // « Annonces »: their own small store (lib/announcements.ts).
  if (ev.type === "announcements") { void useAnnouncements.getState().load(); return; }
  if ((ev as { type?: unknown }).type === "dashboardCards") { botCardsChanged(); return; } // cards the bots keep (lib/botcards.ts)
  if (handleExtensionEvent(ev as { type?: unknown })) return; // wave 7: shared documents (lib/livedocEvents.ts)
  if (handleArtifactDataEvent(ev)) return; // ART-13: an open app's data changed (lib/artifactLive.ts)
  const before = ev.type === "live" ? useStore.getState().live[ev.botId] : undefined;
  useStore.getState().applyEvent(ev);
  if (ev.type === "live") noteLiveForScreen(ev.botId, before, ev.live); // L64: the bot's screen comes into view (lib/autoscreen.ts)
  for (const fn of watchers) { try { fn(ev); } catch { /* a watcher never breaks the stream */ } }
}

/** « Réessayer » after the connection to the server was lost (audit R4): try again now instead of waiting the backoff. */
export function retryEvents(): void {
  if (useStore.getState().online !== false) return;
  delay = 1000;
  open();
}

/** A stream that stays silent (phone woken from sleep, half-open connection) never fires `onerror`: reopen it. */
function checkStale(): void {
  if (!source || useStore.getState().boot !== "ready" || Date.now() - lastEventAt <= STALE_MS) return;
  useStore.setState({ online: false });
  open();
}

export function connectEvents(): void {
  if (source) return;
  delay = 1000;
  open();
  startAnnouncements();
  if (watchdog === undefined) watchdog = window.setInterval(checkStale, 10_000);
  if (!listening) {
    listening = true;
    // A click on a push notification while the app is open: the service worker says which bot to show.
    navigator.serviceWorker?.addEventListener("message", (e: MessageEvent) => {
      const data = e.data as { type?: string; botId?: string; view?: string } | null;
      if (data?.type === "sklubot-open-bot" && data.botId) useStore.getState().selectBot(data.botId);
      // The daily digest ("Aujourd'hui") opens the Today page.
      if (data?.type === "sklubot-open-view" && data.view === "today") useStore.getState().setView("today");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      checkStale();
      const s = useStore.getState();
      const id = s.selectedId;
      if (s.boot === "ready" && s.view === "chat" && id && (s.bots[id]?.unread ?? 0) > 0) void s.markRead(id);
    });
  }
}
