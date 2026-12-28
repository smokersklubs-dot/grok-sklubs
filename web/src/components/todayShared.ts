/**
 * The pieces of « Aujourd'hui » that the entry screens also use (Home): the need icons and opening a need's link.
 * Apart from TodayView.tsx so importing them does not pull the whole day view into the first load.
 */
import { useStore } from "../store";
import type { TodayLink, TodayNeed } from "../types";
import type { IconName } from "./Icon";

export const NEED_ICON: Record<TodayNeed["kind"], IconName> = {
  approval: "shield", question: "chat", cap: "chart", spend: "chart", paused: "pause", stalled: "clock", silent: "clock", continue: "play",
  routine: "alert", connector: "plug", disk: "folder", takeover: "hand", secret: "key", uncertain: "alert", goal: "target", review: "eye", plan: "star", incident: "shield", failure: "alert",
};

export function openLink(link: TodayLink | null) {
  if (!link) return;
  const s = useStore.getState();
  if (link.kind === "settings") return s.openAppSettings(link.section);
  if (link.kind === "surveillance") return s.setView("surveillance");
  if (!s.bots[link.botId]) return;
  if (link.kind === "botSettings") return s.openBotSettings(link.botId, link.tab);
  if (link.kind === "bot") return s.selectBot(link.botId);
  if (link.thread) {
    s.jumpTo(link.botId, link.thread);
    s.openThreadPanel(link.botId, link.thread);
  } else s.jumpTo(link.botId, link.seq);
}
