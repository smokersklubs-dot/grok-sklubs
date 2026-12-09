/**
 * Spec 09, V1-032 — follow-up on unfinished work (docs/TABLEAU.md, « Relance du travail en suspens »).
 *
 * A board task (workboard.ts) that was STARTED — running, waiting for review, blocked, or going out as a pull request —
 * and that nothing has touched for N days (the workspace's setting: 3 by default, 1 to 30, with an off switch) gets ONE
 * gentle reminder to the person responsible for it:
 *  - only for tasks done by a bot shared to a workspace (the team's work), under that workspace's setting;
 *  - the person responsible is the member its owner named for it (« Responsable », the caller's own tasks only, a member
 *    who can reach the bot), else the task's owner (the bot's owner);
 *  - the reminder is a message of the bot that does the task, in that person's view of the bot (their own private
 *    conversation with it when the bot keeps them private, else its chat), and a notification (quiet hours respected);
 *  - one message per person and bot lists their stale tasks, what is unfinished and a proposed next step; the tasks the
 *    team brief's « Priorités » section names come first and are marked;
 *  - never more than once per task for the same quiet spell, and never twice within N days: a task touched again (and
 *    left again) may be reminded once more.
 * Deterministic: no model call; `followUpSweep(at)` takes the clock (tests). The scheduler runs it every 30 minutes,
 * not under NO_SCHEDULER.
 */
import { emit } from "./bus.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { memberThread, memberChatMode } from "./memberchats.js";
import { pushLater } from "./push.js";
import { fail } from "./routeinput.js";
import { bots, clip, now, rows, users, type BotRecord } from "./store.js";
import { briefText, followUpSettings, prioritySection } from "./teambrief.js";
import { botAccess, requireRole, shares } from "./workspaces.js";
import type { FollowedTask } from "./clientshared/teambrief.js";

q.run(`CREATE TABLE IF NOT EXISTS team_followups (
  task_id TEXT NOT NULL, activity_at INTEGER NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, sent_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, activity_at))`);
q.run(`CREATE TABLE IF NOT EXISTS team_task_assignees (
  task_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, set_by TEXT NOT NULL, at INTEGER NOT NULL)`);

const DAY = 86_400_000;
/** The states of a task that was started and is not finished. */
const STARTED = ["running", "review", "blocked", "delivering"];

interface TaskRow { id: string; user_id: string; title: string; state: string; note: string; bot_id: string | null; goal_id: string | null; priority: number; updated_at: number; started_at: number | null }
interface Candidate { task: TaskRow; bot: BotRecord; workspaceId: string; lastActivityAt: number }

/** Started, unfinished tasks done by a bot shared to a workspace, with the bot that really does them. */
function candidates(where = "", ...args: unknown[]): Candidate[] {
  const out: Candidate[] = [];
  const list = q.all<TaskRow & { goal_bot: string | null; goal_at: number | null }>(
    `SELECT t.id, t.user_id, t.title, t.state, t.note, t.bot_id, t.goal_id, t.priority, t.updated_at, t.started_at, g.bot_id AS goal_bot, g.updated_at AS goal_at
     FROM board_tasks t LEFT JOIN bot_goals g ON g.id = t.goal_id
     WHERE t.state IN (${STARTED.map(() => "?").join(", ")}) AND t.started_at IS NOT NULL ${where} ORDER BY t.priority, t.created_at`, ...STARTED, ...(args as never[]));
  for (const t of list) {
    const bot = bots.byId(t.goal_bot ?? t.bot_id ?? "");
    if (!bot || bot.kind !== "agent" || bot.userId !== t.user_id) continue;
    const share = shares.of(bot.id);
    if (!share) continue;
    out.push({ task: t, bot, workspaceId: share.workspaceId, lastActivityAt: Math.max(t.updated_at, t.goal_at ?? 0, t.started_at ?? 0) });
  }
  return out;
}

/** The person a task's reminder goes to: the member named for it (still able to reach its bot), else its owner. */
function assigneeOf(c: Candidate): string {
  const named = q.get<{ user_id: string }>("SELECT user_id FROM team_task_assignees WHERE task_id = ?", c.task.id)?.user_id;
  return named && named !== c.task.user_id && botAccess(named, c.bot.id) ? named : c.task.user_id;
}

const words = (s: string) => new Set(s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4));
/** Whether the brief's « Priorités » section names this task (a shared word of 4 letters or more). */
export function namedInPriorities(brief: string, title: string): boolean {
  const pri = words(prioritySection(brief).join(" "));
  return [...words(title)].some((w) => pri.has(w));
}

const STATE_TEXT: Record<string, string> = { running: "still in progress", review: "waiting for your review", blocked: "still blocked", delivering: "still being delivered" };
function nextStep(loc: string, t: TaskRow): string {
  if (t.state === "review") return tr(loc, "review the result, then accept it or send it back with a note");
  if (t.state === "blocked") return t.note.trim() ? tr(loc, "unblock it: {why}", { why: clip(t.note.trim(), 160) }) : tr(loc, "say what is missing to unblock it");
  if (t.state === "delivering") return tr(loc, "look at its pull request: merge it or close it");
  return tr(loc, "check where it stands, then let it go on, restart it or stop it");
}

/** The reminder's text, in the person's language: what is unfinished, since when, and a proposed next step for each. */
export function followUpText(loc: string, items: Candidate[], brief: string, at: number): string {
  const lines = items.map((c) => {
    const days = Math.max(1, Math.floor((at - c.lastActivityAt) / DAY));
    const pri = brief && namedInPriorities(brief, c.task.title) ? ` ${tr(loc, "(a priority in the team brief)")}` : "";
    return `- ${tr(loc, "“{title}” — {state}, untouched for {days} day(s).", { title: clip(c.task.title, 120), state: tr(loc, STATE_TEXT[c.task.state] ?? c.task.state), days })}${pri} ${tr(loc, "Proposed next step: {step}.", { step: nextStep(loc, c.task) })}`;
  });
  return [tr(loc, "A gentle follow-up on work that was started and has not moved:"), ...lines, "", tr(loc, "Tell me if I should pick it up again, stop it, or what is missing.")].join("\n");
}

/** Where a reminder for `userId` goes in `bot`: their own private conversation, or the bot's chat. */
function viewThread(bot: BotRecord, userId: string): number {
  if (userId === bot.userId || memberChatMode(bot.id) !== "private") return 0;
  return memberThread(bot, { id: userId, name: users.byId(userId)?.name || "?" });
}

export interface FollowUpSent { userId: string; botId: string; taskIds: string[] }

/** One sweep: every stale started task of a shared bot gets its reminder (at most once per quiet spell). */
export function followUpSweep(at = now()): FollowUpSent[] {
  const groups = new Map<string, { userId: string; bot: BotRecord; items: Candidate[]; workspaceId: string }>();
  for (const c of candidates()) {
    const set = followUpSettings(c.workspaceId);
    if (!set.enabled || at - c.lastActivityAt < set.days * DAY) continue;
    if (q.get("SELECT 1 FROM team_followups WHERE task_id = ? AND (activity_at = ? OR sent_at > ?)", c.task.id, c.lastActivityAt, at - set.days * DAY)) continue;
    const userId = assigneeOf(c);
    const key = `${userId}:${c.bot.id}`;
    const g = groups.get(key) ?? { userId, bot: c.bot, items: [], workspaceId: c.workspaceId };
    g.items.push(c);
    groups.set(key, g);
  }
  const sent: FollowUpSent[] = [];
  for (const g of groups.values()) {
    const brief = briefText(g.workspaceId);
    const items = [...g.items].sort((a, b) => Number(namedInPriorities(brief, b.task.title)) - Number(namedInPriorities(brief, a.task.title)) || a.task.priority - b.task.priority);
    const loc = users.localeOf(g.userId);
    const text = followUpText(loc, items, brief, at);
    const bot = bots.byId(g.bot.id);
    if (!bot) continue;
    q.tx(() => { for (const c of items) q.run("INSERT OR IGNORE INTO team_followups (task_id, activity_at, workspace_id, user_id, sent_at) VALUES (?, ?, ?, ?, ?)", c.task.id, c.lastActivityAt, g.workspaceId, g.userId, at); });
    rows.append(bot, { kind: "message", role: "assistant", text }, viewThread(bot, g.userId));
    if (g.userId === bot.userId) { bots.bumpUnread(bot.id); bots.announce(bots.byId(bot.id)); }
    pushLater(g.userId, { kind: "nudge", title: bot.name, body: tr(loc, "A follow-up on {n} unfinished task(s)", { n: items.length }), botId: bot.id });
    sent.push({ userId: g.userId, botId: bot.id, taskIds: items.map((c) => c.task.id) });
  }
  return sent;
}

/** The caller's own started tasks done by their bots shared to this workspace, and who gets each reminder. */
export function followedTasks(userId: string, workspaceId: string): FollowedTask[] {
  const { ws } = requireRole(workspaceId, userId, (p) => p.view);
  return candidates("AND t.user_id = ?", userId).filter((c) => c.workspaceId === ws.id).slice(0, 100).map((c) => {
    const who = assigneeOf(c);
    const named = who !== c.task.user_id;
    return { taskId: c.task.id, title: c.task.title, state: c.task.state, botName: c.bot.name, lastActivityAt: c.lastActivityAt, assigneeId: named ? who : null, assigneeName: users.byId(who)?.name || "?" };
  });
}

/** « Responsable »: the task's owner names a member of the workspace (who can reach the bot), or null for themselves. */
export function setAssignee(userId: string, workspaceId: string, taskId: string, raw: unknown): FollowedTask[] {
  const { ws } = requireRole(workspaceId, userId, (p) => p.view);
  const c = candidates("AND t.user_id = ? AND t.id = ?", userId, taskId).find((x) => x.workspaceId === ws.id);
  if (!c) fail(404, "That task does not exist.");
  const target = raw === null || raw === "" || raw === undefined ? null : String(raw);
  if (target === null || target === userId) q.run("DELETE FROM team_task_assignees WHERE task_id = ?", taskId);
  else {
    if (!botAccess(target, c!.bot.id)) fail(400, "That person cannot reach this bot: choose someone on its access list.");
    q.run("INSERT INTO team_task_assignees (task_id, user_id, set_by, at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET user_id = excluded.user_id, set_by = excluded.set_by, at = excluded.at", taskId, target, userId, now());
  }
  emit(userId, { type: "workspaces" });
  return followedTasks(userId, ws.id);
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 30 minutes; not under NO_SCHEDULER (tests call followUpSweep themselves). */
export function startFollowUps() {
  if (timer || config.schedulerOff) return;
  timer = setInterval(() => { try { followUpSweep(); } catch (err) { console.error("[followups]", (err as Error)?.message ?? err); } }, 30 * 60_000);
  timer.unref?.();
}
