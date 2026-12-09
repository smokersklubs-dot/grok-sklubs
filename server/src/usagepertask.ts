/**
 * V1-058 « Ressources par tâche terminée »: what one finished piece of work costs on average — time, money and tokens —
 * over the last 7 days against the 7 before, with one point a day for a small curve (Settings → Usage). Read only.
 *
 * Only what is really recorded, per kind of work (nothing is guessed or shared out):
 *  - a routine run ended « done » or « quiet » (routines.ts): its time (start → end, routine_run_ends) and its cost
 *    (routine_runs.cost_usd, added by agent/spend.ts addCost). Its tokens are NOT recorded per run: not counted.
 *  - a background task « done » (agent/bgtasks.ts): its helper bot works for it alone, so the helper's usage lines are
 *    the task's tokens (in + out) and cost (an unknown price counts its estimate, like usagedaily.ts); its time is
 *    creation → last change (when it ended).
 *  - a work-board task « done » (workboard.ts): its time (started → ended) only. It runs in its bot's own turns, mixed
 *    with that bot's other work, so its tokens and cost are not known apart: not counted.
 * Each average says how many tasks it rests on. Too few (MIN_TASKS) and it is null: the page says « pas encore assez de
 * données » instead of a number that means nothing. Days are UTC days, like usagedaily.ts.
 */
import { q } from "./db.js";

export const WINDOW_DAYS = 7;
export const MIN_TASKS = 3;
const DAY = 86_400_000;

export type TaskKind = "routine" | "background" | "board";
interface Done { kind: TaskKind; at: number; ms: number | null; usd: number | null; tokens: number | null }

export interface Avg { value: number | null; n: number }
export interface PerTaskWindow { tasks: number; kinds: Record<TaskKind, number>; time: Avg; cost: Avg; tokens: Avg }
export interface PerTaskDay { day: string; tasks: number; ms: number | null; usd: number | null; tokens: number | null }
export interface PerTaskReport {
  windowDays: number;
  minTasks: number;
  current: PerTaskWindow;
  previous: PerTaskWindow;
  /** Change of each average, last 7 days against the 7 before (0.25 = 25 % more), null when either side has too few tasks. */
  trend: { time: number | null; cost: number | null; tokens: number | null };
  /** One point a day over the two windows (oldest first): the day's averages, null on a day with nothing measured. */
  days: PerTaskDay[];
}

const hasTable = (name: string) => !!q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The account's finished tasks that ended in [from, to). */
export function finishedTasks(userId: string, from: number, to: number): Done[] {
  const out: Done[] = [];
  if (hasTable("routine_run_ends")) {
    for (const r of q.all<{ at: number; ended: number; usd: number }>(
      `SELECT x.at AS at, e.ended_at AS ended, x.cost_usd AS usd FROM routine_runs x JOIN routine_run_ends e ON e.run_id = x.id
       JOIN routines r ON r.id = x.routine_id JOIN bots b ON b.id = r.bot_id
       WHERE b.user_id = ? AND x.status IN ('done', 'quiet') AND e.ended_at >= ? AND e.ended_at < ?`, userId, from, to)) {
      out.push({ kind: "routine", at: r.ended, ms: Math.max(0, r.ended - r.at), usd: Math.max(0, num(r.usd) ?? 0), tokens: null });
    }
  }
  for (const r of q.all<{ created: number; ended: number; helper: string | null; n: number; tok: number | null; usd: number | null }>(
    `SELECT t.created_at AS created, t.updated_at AS ended, t.helper_id AS helper,
       (SELECT COUNT(*) FROM usage u WHERE u.user_id = b.user_id AND u.bot_id = t.helper_id) AS n,
       (SELECT SUM(u.input_tokens + u.output_tokens) FROM usage u WHERE u.user_id = b.user_id AND u.bot_id = t.helper_id) AS tok,
       (SELECT SUM(u.cost_usd + COALESCE(u.est_cost_usd, 0)) FROM usage u WHERE u.user_id = b.user_id AND u.bot_id = t.helper_id) AS usd
     FROM bg_tasks t JOIN bots b ON b.id = t.bot_id
     WHERE b.user_id = ? AND t.state = 'done' AND t.updated_at >= ? AND t.updated_at < ?`, userId, from, to)) {
    const measured = !!r.helper && r.n > 0; // no usage line: nothing recorded for it, not « 0 tokens »
    out.push({ kind: "background", at: r.ended, ms: Math.max(0, r.ended - r.created), usd: measured ? Math.max(0, num(r.usd) ?? 0) : null, tokens: measured ? Math.max(0, num(r.tok) ?? 0) : null });
  }
  if (hasTable("board_tasks")) {
    for (const r of q.all<{ started: number; ended: number }>(
      "SELECT started_at AS started, ended_at AS ended FROM board_tasks WHERE user_id = ? AND state = 'done' AND started_at IS NOT NULL AND ended_at >= ? AND ended_at < ?", userId, from, to)) {
      out.push({ kind: "board", at: r.ended, ms: Math.max(0, r.ended - r.started), usd: null, tokens: null });
    }
  }
  return out;
}

const avg = (list: Done[], pick: (d: Done) => number | null, min: number): Avg => {
  const v = list.map(pick).filter((x): x is number => x !== null);
  return { value: v.length >= min ? v.reduce((a, b) => a + b, 0) / v.length : null, n: v.length };
};

function windowOf(list: Done[]): PerTaskWindow {
  const kinds: Record<TaskKind, number> = { routine: 0, background: 0, board: 0 };
  for (const d of list) kinds[d.kind]++;
  return { tasks: list.length, kinds, time: avg(list, (d) => d.ms, MIN_TASKS), cost: avg(list, (d) => d.usd, MIN_TASKS), tokens: avg(list, (d) => d.tokens, MIN_TASKS) };
}

const change = (now: Avg, before: Avg): number | null =>
  now.value === null || before.value === null || !(before.value > 0) ? null : Math.round(((now.value - before.value) / before.value) * 1000) / 1000;

export function usagePerTask(userId: string, nowMs = Date.now()): PerTaskReport {
  const today = Math.floor(nowMs / DAY) * DAY;
  const end = today + DAY, mid = end - WINDOW_DAYS * DAY, start = mid - WINDOW_DAYS * DAY;
  const all = finishedTasks(userId, start, end);
  const current = windowOf(all.filter((d) => d.at >= mid)), previous = windowOf(all.filter((d) => d.at < mid));
  const days: PerTaskDay[] = [];
  for (let ms = start; ms < end; ms += DAY) {
    const list = all.filter((d) => d.at >= ms && d.at < ms + DAY);
    days.push({ day: new Date(ms).toISOString().slice(0, 10), tasks: list.length, ms: avg(list, (d) => d.ms, 1).value, usd: avg(list, (d) => d.usd, 1).value, tokens: avg(list, (d) => d.tokens, 1).value });
  }
  return {
    windowDays: WINDOW_DAYS, minTasks: MIN_TASKS, current, previous,
    trend: { time: change(current.time, previous.time), cost: change(current.cost, previous.cost), tokens: change(current.tokens, previous.tokens) },
    days,
  };
}
