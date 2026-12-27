import type { GoalRecord } from "./goals.js";
import { currentMission } from "./decision-context.js";
import { missionResultExists } from "./missionproof.js";
import { missionRow } from "../missionroutes.js";
import { unkeptPromises } from "../missionpromises.js";

/** Only launched mission goals: re-read the exact persisted mission and its evidence.
 * An ordinary goal keeps its existing behavior. A mission's prose report is not a
 * verified result; historical complete rows are not retroactively altered.
 * This certifies the existing proof contract (existence/provenance), not semantics. */
export function missionGoalEvidenceCurrent(g: GoalRecord): boolean {
  if (g.origin !== "mission") return true;
  try {
    const linked = currentMission(g);
    const m = linked && missionRow(linked.id);
    if (!m || m.user_id !== g.userId || m.bot_id !== g.botId || m.status !== "done") return false;
    const raw: unknown = JSON.parse(m.helpers);
    const helpers = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
    const verify = (link: { kind: string; ref: string; target_bot_id: string | null }) =>
      missionResultExists(m, g.botId, helpers, link);
    return missionResultExists(m, g.botId, helpers) && unkeptPromises(m.id, verify).length === 0;
  } catch { return false; }
}
