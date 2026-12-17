/**
 * Missions → native engine (docs/product/FINAL-PIXEL-CLOSE-OWNER-ACCEPTANCE.md:31): a mission put « en cours » with a
 * responsible bot is entrusted to that bot through the same path as a board task (workboard.ts `dispatch`): a thread of
 * its conversation, a goal of the bot (agent/goals.ts) and one durable queued turn (agent/loop.ts `enqueue`). No other
 * scheduler. The conversation is linked to the mission, so the bot's tool calls, decisions, pages and files of that
 * turn join the mission on their own (agent/missionlinks.ts).
 *
 * Idempotent: one launch per mission and responsible bot, recorded as the work link
 * (`conversation`, `mission-launch:<bot id>`) in the same SQLite savepoint as the queued turn — a status saved again, a
 * replayed request or a restart never sends a second brief; the queued turn itself survives a restart (bot_queue).
 * A draft never starts anything. Only the bot's own account may make it work: a shared bot is never started from a
 * mission by someone else (the member asks it in its conversation instead).
 */
import { q } from "./db.js";
import { emit } from "./bus.js";
import { config } from "./config.js";
import { createGoal, goalRoundPrompt, goals, onGoalStatus, type GoalRecord } from "./agent/goals.js";
import { enqueue } from "./agent/loop.js";
import { audit, bots, clip, now, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { tr } from "./i18n.js";
import { languageName } from "./clientshared/locales.js";
import { workPathOf } from "./clientshared/workpaths.js";
import type { MissionRow } from "./missionroutes.js";

export type LaunchOutcome =
  | { launched: true; botId: string; thread: number; goalId: string }
  | { launched: false; reason: "not_running" | "board" | "already" | "no_agent" | "not_owner" | "error" };

/** The idempotency key of a launch: one per mission and responsible bot. */
export const launchRef = (botId: string): string => `mission-launch:${botId}`;

/** The launch already recorded for this mission and bot, if any. */
export function launchOf(missionId: string, botId: string | null): { at: number; botId: string; generation: number; thread: number } | null {
  if (!botId) return null;
  const r = q.get<{ created_at: number; target_bot_id: string; target_generation: number | null; target_thread: number | null }>(
    "SELECT created_at, target_bot_id, target_generation, target_thread FROM work_links WHERE object_kind = 'mission' AND object_id = ? AND kind = 'conversation' AND ref = ?",
    missionId, launchRef(botId),
  );
  return r ? { at: r.created_at, botId: r.target_bot_id, generation: r.target_generation ?? 0, thread: r.target_thread ?? 0 } : null;
}

/** What the bot is told in its first round (English like every brief; the owner's language is asked at the end). */
export function missionBrief(m: MissionRow, owner: string): string {
  const loc = users.localeOf(owner);
  const helpers = (() => { try { return (JSON.parse(m.helpers) as unknown[]).filter((h): h is string => typeof h === "string"); } catch { return []; } })();
  const constraints = [
    m.deadline != null ? `- Deadline: ${new Date(m.deadline).toISOString()}` : "",
    m.budget_usd != null ? `- Budget: at most ${m.budget_usd} USD` : "",
    m.approvals === "ask_first" ? "- Ask the owner before every action with an effect outside (send, publish, pay, delete)." : "",
    helpers.length ? `- Helpers: ${helpers.map((h) => bots.byId(h)?.name ?? h).join(", ")}` : "",
  ].filter(Boolean);
  return [
    `[Mission “${m.title}” (id ${m.id}) — entrusted to you by the owner]`,
    `Mission page: ${config.publicUrl}${workPathOf({ kind: "mission", missionId: m.id })}`,
    m.goal ? `What done looks like:\n${m.goal}` : "",
    constraints.length ? `Constraints:\n${constraints.join("\n")}` : "",
    `Report on the mission as you go with mission_update (missionId ${m.id}): progress and its note; status "done" with what you produced and where, or "blocked" with the reason.`,
    "When it is done, mark the goal complete with evidence (what you produced and where). If you cannot finish, mark it blocked with the reason.",
    loc && loc !== "en" ? `Answer the owner in ${languageName(loc)}.` : "",
  ].filter(Boolean).join("\n\n");
}

const record = (m: MissionRow, actor: { id: string; name: string; kind: string }, kind: string, text: string, data: Record<string, unknown>): void => {
  q.run(
    "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES ('mission', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    m.id, m.rev, actor.kind, actor.id, actor.name, kind, text, JSON.stringify(data), now(),
  );
};

/**
 * Entrusts a running mission to its responsible bot, once. `transition`: the status (or the bot) changed in this
 * request — only then is a refusal written to the activity, so saving the same state again adds nothing.
 * Never throws: a launch that cannot happen is said in the activity, it does not undo the save.
 */
export function launchMission(user: UserRecord, m: MissionRow, transition: boolean): LaunchOutcome {
  if (m.status !== "running") return { launched: false, reason: "not_running" };
  if (m.origin_kind === "board" || m.id.startsWith("mis_bt_")) return { launched: false, reason: "board" }; // the board runs its own card
  const bot: BotRecord | null = m.bot_id ? bots.byId(m.bot_id) ?? null : null;
  const system = { id: "system", name: "", kind: "system" };
  if (!bot) {
    if (transition) record(m, system, "launch_skipped", "", { reason: "no_agent" });
    return { launched: false, reason: "no_agent" };
  }
  if (launchOf(m.id, bot.id)) return { launched: false, reason: "already" };
  if (bot.userId !== user.id) {
    if (transition) record(m, system, "launch_skipped", bot.name, { reason: "not_owner", botId: bot.id });
    return { launched: false, reason: "not_owner" };
  }
  try {
    const loc = users.localeOf(bot.userId);
    const thread = rows.append(bot, { kind: "message", role: "assistant", text: tr(loc, "Mission “{title}”: entrusted to me, starting…", { title: m.title }) }, 0).seq;
    bots.bumpUnread(bot.id);
    const g = createGoal(bot, { objective: tr(loc, "Mission “{title}”", { title: clip(m.title, 120) }), thread, origin: "mission" });
    goals.set(g, { queued: true });
    let linked = false;
    enqueue(bot.id, { kind: "system", text: `${goalRoundPrompt(g, 1)}\n\n${missionBrief(m, bot.userId)}`, thread, goalRound: g.id, origin: "mission", depth: 0 }, () => {
      // Same savepoint as the queued turn: the brief and its receipt exist together or not at all.
      const ins = q.run(
        "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, 'conversation', ?, ?, ?, ?, ?, ?, ?)",
        m.id, launchRef(bot.id), clip(m.title, 200), bot.id, bot.generation, thread, thread, now(),
      );
      if (!ins.changes) throw new Error("mission already launched");
      q.run(
        "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, 'execution', ?, '', NULL, NULL, NULL, NULL, ?)",
        m.id, `goal:${g.id}`, now(),
      );
      record(m, { id: user.id, name: user.name, kind: "user" }, "launched", bot.name, { botId: bot.id, generation: bot.generation, thread, goalId: g.id });
      linked = true;
    });
    if (!linked) return { launched: false, reason: "already" };
    audit(bot.userId, "system", `${bot.name}: mission started — ${clip(m.title, 120)}`, bot.id);
    return { launched: true, botId: bot.id, thread, goalId: g.id };
  } catch (err) {
    console.error("[mission launch]", (err as Error).message);
    if (launchOf(m.id, bot.id)) return { launched: false, reason: "already" };
    record(m, system, "launch_skipped", bot.name, { reason: "error", botId: bot.id });
    return { launched: false, reason: "error" };
  }
}

let hooked = false;
/** The end of a mission's goal (complete, blocked, stopped, round limit) is written to the mission's activity. */
export function hookMissionGoals(): void {
  if (hooked) return;
  hooked = true;
  onGoalStatus((g: GoalRecord) => {
    if (g.origin !== "mission" || !["complete", "blocked", "limit", "stopped"].includes(g.status)) return;
    const link = q.get<{ object_id: string }>("SELECT object_id FROM work_links WHERE object_kind = 'mission' AND kind = 'execution' AND ref = ?", `goal:${g.id}`);
    const m = link ? q.get<MissionRow>("SELECT * FROM missions WHERE id = ?", link.object_id) : undefined;
    if (!m) return;
    const bot = bots.byId(g.botId);
    record(m, { id: g.botId, name: bot?.name ?? "", kind: "bot" }, "agent_goal", clip(g.summary || g.reason || "", 300), { status: g.status, goalId: g.id });
    for (const u of new Set([m.user_id, m.created_by])) emit(u, { type: "work", object: "mission", id: m.id, rev: m.rev, change: "updated" } as unknown as Parameters<typeof emit>[1]);
  });
}
