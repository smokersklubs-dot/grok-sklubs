import { create } from "zustand";
import { errText } from "../api";
import { t } from "../i18n";
import { useStore } from "../store";
import type { ConversationTarget } from "../types";
import { parseWorkPath, type WorkPath } from "../../../server/src/clientshared/workpaths";
import { NOTHING_OPEN, type WorkOpen } from "./destinations";
import { resolveRef } from "./workApi";
import { nativeForHistorical } from "./legacyDestinationBridge";

/**
 * Missions and Créations — what is open inside the two destinations (a mission, a création and one of its versions), kept
 * apart from the main store (store.ts is at its size limit). The address follows it (lib/useRoute.ts: `&mission=`,
 * `&creation=`, `&version=`), so a reload, Back and Forward, a shared link and a resolver path (`/missions/<id>`…,
 * clientshared/workpaths.ts) open the same screen.
 */
// Focus, like a click on the profile's jump links, is a one-shot intent, not another history entry.
export const useWorkRoute = create<WorkOpen & { agentFocus?: "activity" }>(() => ({ ...NOTHING_OPEN }));

/** Show a mission's page (null: the list of missions). */
export function openMission(id: string | null): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, mission: id });
  const s = useStore.getState();
  if (s.view !== "tasks") s.setView(nativeForHistorical("missions"));
}

/** Show the agenda of Missions: the week of planned tasks and the owner's availability (false: the list). */
export function openAgenda(open = true): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, agenda: open });
  const s = useStore.getState();
  if (s.view !== "tasks") s.setView(nativeForHistorical("missions"));
}

/** Show a création's page, on one of its versions (null: the catalogue). */
export function openCreation(id: string | null, version: string | null = null): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, creation: id, version: id ? version : null });
  const s = useStore.getState();
  if (s.view !== "docs") s.setView(nativeForHistorical("creations"));
}

/** Show an agent's profile (lot C, `?view=agents&agent=<id>`; null: the team). */
export function openAgent(id: string | null, agentFocus?: "activity"): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, agent: id, agentFocus });
  const s = useStore.getState();
  if (s.view !== "agents") s.setView(nativeForHistorical("agents"));
}

/** Show an app's page in Applications (lot D, `?view=apps&app=<id>`; null: the catalogue). */
export function openApp(id: string | null): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, app: id });
  const s = useStore.getState();
  if (s.view !== "apps") s.setView("apps");
}

/** Show a source's page in Connaissances (lot D, `?view=knowledge&source=<id>`; null: every source). */
export function openSource(id: string | null): void {
  useWorkRoute.setState({ ...NOTHING_OPEN, source: id });
  const s = useStore.getState();
  if (s.view !== "knowledge") s.setView("knowledge");
}

/**
 * Open the exact place of a conversation: the message in the current conversation of the bot (its thread opened beside),
 * or an earlier conversation in the history viewer. A bot that is gone: nothing opens and the caller says so.
 */
export function openConversationTarget(t: ConversationTarget): boolean {
  const s = useStore.getState();
  const bot = s.bots[t.botId];
  if (!bot) return false;
  const current = s.threads[t.botId]?.generation ?? bot.generation;
  if (t.generation !== current) { s.openHistory({ botId: t.botId, generation: t.generation, seq: t.seq ?? 0 }); return true; }
  if (t.thread) { s.jumpTo(t.botId, t.thread); s.openThreadPanel(t.botId, t.thread); return true; }
  if (t.seq != null) s.jumpTo(t.botId, t.seq); else s.selectBot(t.botId);
  return true;
}

/** Open what a stable reference names (`decision:…`, `message:…`, `mission:…`): asks the server's resolver. */
export async function openRef(ref: string): Promise<void> {
  const s = useStore.getState();
  const account = s.user?.id;
  if (!account) return;
  try {
    const r = await resolveRef(ref, account);
    if (useStore.getState().user?.id !== account) return;
    if (r.kind === "mission" && r.missionId) return openMission(r.missionId);
    if ((r.kind === "creation" || r.kind === "version") && r.creationId) return openCreation(r.creationId, r.kind === "version" ? r.versionId : null);
    if (r.conversation && openConversationTarget(r.conversation)) return;
    s.showToast(t("work.cannotOpen"));
  } catch (e) { if (useStore.getState().user?.id === account) s.showToast(errText(e)); }
}

/** Open a resolver path (`/missions/<id>`, `/creations/<id>/versions/<vid>`, `/decisions/<id>`, `/conversations/…`). */
export function openWorkPath(w: WorkPath): void {
  if (w.kind === "mission") return openMission(w.missionId);
  if (w.kind === "creation") return openCreation(w.creationId, w.versionId);
  if (w.kind === "decision") { void openRef(`decision:${w.approvalId}`); return; }
  void openRef(`message:${w.botId}:${w.generation}:${w.seq}`);
}

/** The resolver path the page was opened on, read once before the app rewrites the address (null: none). */
export const INITIAL_WORK_PATH: WorkPath | null = typeof window === "undefined" ? null : parseWorkPath(window.location.pathname);
