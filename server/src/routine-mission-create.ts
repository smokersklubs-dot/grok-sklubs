// Mission checks of « routine_create », moved out of agent/tools.ts (file-size ratchet): same rules, same messages.
import { bots, type BotRecord } from "./store.js";
import { missionConfig, parseMissionConfig, type MissionConfig } from "./routine-missions.js";
import type { RoutineRecord } from "./routines.js";

type CreateContext = { bot: BotRecord; origin?: string; signal: AbortSignal };
/** The mission settings asked for (null: an ordinary routine), or the refusal to return to the bot. */
export function missionForCreate(a: Record<string, any>, c: CreateContext, kind: string): { mission: MissionConfig | null } | { error: string } {
  let mission: MissionConfig | null;
  try { mission = parseMissionConfig(a.mission_mode, a.ends_at); } catch (err) { return { error: (err as Error).message }; }
  if (a.run_now !== undefined && !mission) return { error: "run_now applies only to a managed mission." };
  if (mission && /^\s*\/(?:goal|objectif)\b/i.test(String(a.prompt ?? ""))) return { error: "Use an ordinary self-contained mission cycle prompt, not a nested /goal command." };
  if (mission && (kind !== "cron" || c.origin !== "user" || !a.timezone || c.signal.aborted || bots.byId(c.bot.id)?.generation !== c.bot.generation))
    return { error: "A continuing mission requires the owner's request, cron, an explicit time zone and the current conversation." };
  return { mission };
}
/** An identical routine already exists: kept, unless its mission settings differ (then the owner reviews it). */
export function missionTwinResult(twin: RoutineRecord, mission: MissionConfig | null) {
  const existing = missionConfig(twin.id);
  if ((mission || existing) && (mission?.mode !== existing?.mode || mission?.endsAt !== existing?.endsAt))
    return { content: "An identical routine already exists with different mission settings. Review it with the owner rather than creating a duplicate.", isError: true };
  return { content: JSON.stringify({ id: twin.id, mission: existing, note: "An identical routine already exists; it was kept and no copy was made." }), summary: twin.name };
}
