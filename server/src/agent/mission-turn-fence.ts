// Fences for managed recurring missions and end-of-work reviews, moved out of loop.ts (file-size ratchet):
// the same checks, run at the same points of the queue and of the turn.
import { q } from "../db.js";
import { runs } from "../routines.js";
import { missionIdOfRun, missionRunAllowed } from "../routine-missions.js";
import { rows, type BotRecord } from "../store.js";
import { isEngineRef } from "./engine.js";
import type { Trigger } from "./turn-request.js";

/** The routine run a trigger belongs to: a routine run itself, or a system continuation spent on that routine. */
export function missionRunOf(trigger: Trigger): string | undefined {
  return trigger.kind === "routine" ? trigger.runId : trigger.kind === "system" && trigger.spendScope?.startsWith("routine:") ? trigger.spendScope.slice(8) : undefined;
}

/** A system continuation of a managed mission's run carries the mission it belongs to. */
export function tagMissionRun(trigger: Trigger): Trigger {
  if (trigger.kind !== "system" || !trigger.spendScope?.startsWith("routine:") || trigger.missionRoutine) return trigger;
  const mission = missionIdOfRun(trigger.spendScope.slice(8));
  return mission ? { ...trigger, missionRoutine: mission } : trigger;
}

/** Fences delayed or recovered managed cycles and automatic continuations. True: the queued work must not run. */
export function missionRunFenced(botId: string, trigger: Trigger): boolean {
  const missionRun = missionRunOf(trigger);
  const expected = trigger.kind === "routine" || trigger.kind === "system" ? trigger.missionRoutine : undefined;
  if (!(expected || missionRun) || (missionRun && missionRunAllowed(botId, missionRun, Date.now(), expected))) return false;
  if (missionRun && q.get("SELECT 1 FROM routine_runs WHERE id=? AND status='running'", missionRun))
    runs.finish(missionRun, trigger.continuation === "restart_after_action" ? "error" : "skipped", "Mission stopped or expired before execution; inspect any earlier uncertain effects.");
  return true;
}

/** A managed mission does not run on a direct CLI engine yet. True: the turn was refused (and the owner told why). */
export function managedRunNeedsGuardedModel(bot: BotRecord, trigger: Trigger, thread: number): boolean {
  const managedRun = missionRunOf(trigger);
  if (!managedRun || !missionIdOfRun(managedRun) || !isEngineRef(bot.model)) return false;
  if (trigger.kind === "routine") runs.finish(managedRun, "skipped", "Managed mission requires a guarded API/local model until direct CLI tool authorization is qualified.");
  rows.append(bot, { kind: "notice", tone: "warn", text: "Choose a guarded API/local model for this recurring mission in its existing model settings. Direct CLI execution is not yet qualified for unattended external actions." }, thread);
  return true;
}

/** An end-of-work review queued for an older lease, generation or last message is dropped (and its lease cleared). */
export function staleEndReview(bot: BotRecord, trigger: Trigger, thread: number): boolean {
  if (trigger.kind !== "system" || !trigger.endReview) return false;
  const { lease, generation, anchor } = trigger.endReview;
  const latest = rows.recentMessages(bot.id, bot.generation, 1, thread).at(-1)?.seq ?? 0;
  if (generation === bot.generation && latest === anchor && q.get("SELECT 1 FROM end_checks WHERE bot_id = ? AND thread = ? AND updated_at = ?", bot.id, thread, lease)) return false;
  q.run("DELETE FROM end_checks WHERE bot_id = ? AND thread = ? AND updated_at = ?", bot.id, thread, lease);
  return true;
}
