/**
 * The pieces of the « Centre de commandement » that the entry screens also use (Home, the agents' cards): the live
 * cards hook and the "what it does now" line. They live apart from CommandView.tsx so importing them does not pull
 * the whole command view (and, through it, the studios and the computer viewer) into the first load.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { CommandCard, CommandState, CommandView as View, Live } from "../types";
import { relTime } from "../lib/format";
import { activityPhrase } from "./Transcript";
import type { IconName } from "./Icon";

export const STATE_ICON: Record<CommandState, IconName> = { working: "bolt", waiting: "hand", error: "alert", paused: "pause", idle: "moon" };

/** What in the store means the cards changed: turns starting or stopping, waits, pauses, computers, the roster. */
function liveKey(live: Record<string, Live>): string {
  return Object.entries(live).map(([id, l]) => `${id}:${l.running ? 1 : 0}${l.awaiting ? 1 : 0}`).sort().join(",");
}

export function useCommand() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const load = useCallback(async () => {
    setBusy(true);
    try { setView(await api<View>("GET", "/command")); setError(null); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }, []);
  const soon = useCallback(() => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void load(), 1200); }, [load]);
  useEffect(() => {
    void load();
    let key = liveKey(useStore.getState().live);
    const off = useStore.subscribe((s, prev) => {
      const next = s.live === prev.live ? key : liveKey(s.live);
      if (next !== key || s.bots !== prev.bots || s.pauses !== prev.pauses || s.computer !== prev.computer || s.tasks !== prev.tasks || s.usageTick !== prev.usageTick || s.sections !== prev.sections) { key = next; soon(); }
    });
    const again = () => { if (document.visibilityState === "visible") void load(); };
    const poll = window.setInterval(again, 30_000);
    document.addEventListener("visibilitychange", again);
    return () => { off(); window.clearInterval(poll); window.clearTimeout(timer.current); document.removeEventListener("visibilitychange", again); };
  }, [load, soon]);
  return { view, error, busy, load, setError };
}

/** What the card says the bot is doing right now. */
export function nowLine(c: CommandCard, now: number, t: ReturnType<typeof useT>): { icon: IconName; text: string } {
  if (c.state === "paused" && c.pause) {
    const why = t(`command.pausedBy.${c.pause.by}` as Key);
    return { icon: "pause", text: c.pause.queued ? `${why} · ${tn("command.queued", c.pause.queued)}` : why };
  }
  if (c.live.awaiting) return { icon: "hand", text: c.live.awaiting.reason || t("activity.waiting") };
  if (c.live.running) return { icon: "bolt", text: c.live.caption || activityPhrase(c.live, [], now) };
  if (c.awaiting) return { icon: "hand", text: tn("command.awaiting", c.awaiting) };
  if (c.state === "error") return { icon: "alert", text: t("command.incidentWaiting") };
  if (c.missions) return { icon: "bolt", text: t("command.workingOn") };
  return { icon: "moon", text: t("command.idleSince", { time: relTime(c.lastActivityAt, now) }) };
}
