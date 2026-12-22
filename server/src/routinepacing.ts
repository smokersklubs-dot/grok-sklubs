/**
 * Routine pacing (scheduler.ts calls it; ideas from OpenClaw, Nightly, OMB, CopilotKit and the timon clean-room spec
 * T37 / T45 — our own code):
 *
 * L62 — a failed run is first tried again after a growing wait (5, 15, 30 minutes) before it counts as a failure; only
 * the FIRST failure after a success is said in the chat (one notice); after ROUTINE_FAIL_PAUSE counted failures in a row
 * the routine is no longer paused but SPACED: a due time is skipped until a growing gap since the last failure has passed
 * (1 h, 2 h, 4 h … at most a day), and one notice says so. A run that works again resets everything. Runs made up after
 * a restart are spread out instead of all starting at once.
 *
 * L183 — night work paced by quotas: a routine marked "heavy" (routineoptions.ts) whose bot's subscription is at its
 * usage limit (agent/sublimit.ts, the time the tool itself gave) does not run on the backup model nor wait in the queue:
 * it is set for the reset time; several heavy routines of one account waiting for the same window start 10 minutes apart.
 *
 * « Travail de nuit » (nightshift.ts) uses the same table: a heavy routine due outside the window is set for its opening.
 *
 * One owner per new try: a scheduled run that failed is tried again HERE only. The failure coordinator (agent/failures.ts)
 * asks scheduledTryIn first and plans nothing of its own while a try is left; a run whose work goes on in another turn
 * (carriedOn: after the time limit, a stall, « Continuer »; takenOver: « Réessayer », a teammate) is not tried here.
 *
 * Pending tries live in a table, so a restart keeps them.
 */
import { q } from "./db.js";
import { ROUTINE_FAIL_PAUSE } from "./routines.js";
import { now } from "./store.js";

q.run("CREATE TABLE IF NOT EXISTS routine_pacing (routine_id TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, due_at INTEGER, kind TEXT NOT NULL DEFAULT 'retry', last_error_at INTEGER, note TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL DEFAULT '')");

/** Waits before each new try of a failed run. */
export const RETRY_DELAYS_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000];
/** First gap of a spaced routine, doubled at each further failure, at most a day. */
export const SPACING_BASE_MS = 3600_000;
export const SPACING_MAX_MS = 86_400_000;
/** Heavy routines waiting for the same quota window start this far apart. */
export const QUOTA_STAGGER_MS = 10 * 60_000;
/** Runs made up after a restart start this far apart. */
export const CATCHUP_STAGGER_MS = 30_000;

interface PacingRow { routine_id: string; attempts: number; due_at: number | null; kind: string; last_error_at: number | null; note: string; user_id: string }
const rowOf = (id: string) => q.get<PacingRow>("SELECT * FROM routine_pacing WHERE routine_id = ?", id);

/** Whether a failed run of this routine is tried again on its own: not a webhook's or an app's (its data came with it), nor a spaced one. */
export const replayable = (r: { trigger: string; failures: number }) => (r.trigger === "cron" || r.trigger === "once") && r.failures < ROUTINE_FAIL_PAUSE;

/** In how long this run is tried again if it fails now, or null when the scheduler will not (its tries are used up, or it is never replayed). */
export function scheduledTryIn(runId: string): number | null {
  const r = q.get<{ id: string; trigger: string; failures: number; enabled: number }>("SELECT r.id, r.trigger, r.failures, r.enabled FROM routine_runs x JOIN routines r ON r.id = x.routine_id WHERE x.id = ?", runId);
  if (!r || !r.enabled || !replayable(r)) return null;
  const cur = rowOf(r.id);
  return RETRY_DELAYS_MS[cur?.kind === "retry" ? cur.attempts : 0] ?? null;
}

/** What to do with a run that just failed. */
export type FailurePlan = { kind: "retry"; attempt: number; inMs: number } | { kind: "count" };

/**
 * A run failed: a new try is set (and the caller does NOT count the failure yet), unless the tries are used up or the
 * routine is already spaced out, then the failure counts (the tries start over for the next due time).
 */
export function planAfterFailure(routineId: string, alreadySpaced: boolean, note: string): FailurePlan {
  const cur = rowOf(routineId);
  const attempts = cur?.kind === "retry" ? cur.attempts : 0;
  const t = now();
  if (!alreadySpaced && attempts < RETRY_DELAYS_MS.length) {
    const inMs = RETRY_DELAYS_MS[attempts];
    q.run("INSERT INTO routine_pacing (routine_id, attempts, due_at, kind, last_error_at, note) VALUES (?, ?, ?, 'retry', ?, ?) ON CONFLICT(routine_id) DO UPDATE SET attempts = excluded.attempts, due_at = excluded.due_at, kind = 'retry', last_error_at = excluded.last_error_at, note = excluded.note",
      routineId, attempts + 1, t + inMs, t, note.slice(0, 300));
    return { kind: "retry", attempt: attempts + 1, inMs };
  }
  q.run("INSERT INTO routine_pacing (routine_id, attempts, due_at, kind, last_error_at, note) VALUES (?, 0, NULL, 'retry', ?, ?) ON CONFLICT(routine_id) DO UPDATE SET attempts = 0, due_at = NULL, kind = 'retry', last_error_at = excluded.last_error_at, note = excluded.note",
    routineId, t, note.slice(0, 300));
  return { kind: "count" };
}

/** A run went through: pending tries and spacing are forgotten. */
export function clearPacing(routineId: string): void { q.run("DELETE FROM routine_pacing WHERE routine_id = ?", routineId); }

/** The run was stopped, or its work goes on elsewhere: no new try, and the next failure starts from the first one (the spacing stays). */
export function endTries(routineId: string): void { q.run("UPDATE routine_pacing SET attempts = 0, due_at = NULL WHERE routine_id = ? AND kind = 'retry'", routineId); }

/** « Stop »: the new tries set for a bot's routines are dropped. Returns how many. */
export const endTriesOf = (botId: string): number => Number(q.run("UPDATE routine_pacing SET attempts = 0, due_at = NULL WHERE kind = 'retry' AND due_at IS NOT NULL AND routine_id IN (SELECT id FROM routines WHERE bot_id = ?)", botId).changes);

/** Whether a new try is set for one of a bot's routines. */
export const hasTries = (botId: string): boolean => !!q.get("SELECT 1 FROM routine_pacing WHERE kind = 'retry' AND due_at IS NOT NULL AND routine_id IN (SELECT id FROM routines WHERE bot_id = ?)", botId);

/** The same try, a little later (its model is known not to answer yet). */
export function postponeTry(routineId: string): void { q.run("UPDATE routine_pacing SET due_at = ? WHERE routine_id = ? AND kind = 'retry'", now() + RETRY_DELAYS_MS[0], routineId); }

/** The owner takes a failed run over (« Réessayer », a teammate…): the scheduler's own try is dropped. */
export function takenOver(runId: string): void {
  const r = q.get<{ routine_id: string }>("SELECT routine_id FROM routine_runs WHERE id = ?", runId);
  if (r) endTries(r.routine_id);
}

/** « Continuer » under what a run working in the main chat wrote (`at`): its owner takes that run over. */
export function takenOverAt(botId: string, at: number): void {
  const r = q.get<{ run: string | null }>(`SELECT json_extract(trigger, '$.runId') AS run FROM bot_queue WHERE bot_id = ? AND CASE WHEN json_valid(trigger) THEN json_extract(trigger, '$.kind') = 'routine' AND json_extract(trigger, '$.thread') IS NULL ELSE 0 END
    AND started_at <= ? AND done_at >= ? ORDER BY id DESC LIMIT 1`, botId, at, at);
  if (r?.run) takenOver(r.run);
}

/**
 * Whether the work of this run goes on in another turn: one that picks work back up (after the time limit, a stall, by
 * « Continuer »…) and bills to the same run or came later in the run's own thread.
 */
export function carriedOn(runId: string): boolean {
  const own = q.get<{ bot_id: string; id: number | null; thread: number | null }>(
    `SELECT r.bot_id, b.id, json_extract(b.trigger, '$.thread') AS thread FROM routine_runs x JOIN routines r ON r.id = x.routine_id
     LEFT JOIN bot_queue b ON b.bot_id = r.bot_id AND json_valid(b.trigger) AND json_extract(b.trigger, '$.runId') = x.id WHERE x.id = ? ORDER BY b.id DESC LIMIT 1`, runId);
  if (!own) return false;
  return !!q.get(
    `SELECT 1 FROM (SELECT id, trigger FROM bot_queue WHERE bot_id = ? AND json_valid(trigger)) WHERE json_extract(trigger, '$.kind') = 'system'
     AND (json_extract(trigger, '$.resumeOf') IS NOT NULL OR json_extract(trigger, '$.byPerson') = 1)
     AND (json_extract(trigger, '$.spendScope') = ? OR (id > ? AND json_extract(trigger, '$.thread') = ?)) LIMIT 1`,
    own.bot_id, `routine:${runId}`, own.id ?? 0, own.thread ?? -1);
}

/** The gap a routine with `failures` counted failures waits since its last failure (0: not spaced). */
export function spacingGap(failures: number, threshold: number): number {
  if (failures < threshold) return 0;
  return Math.min(SPACING_MAX_MS, SPACING_BASE_MS * 2 ** Math.min(10, failures - threshold));
}

/** A due time of a spaced routine that comes too soon after its last failure: skipped (returns when it may run again). */
export function spacedUntil(routineId: string, failures: number, threshold: number): number | null {
  const gap = spacingGap(failures, threshold);
  if (!gap) return null;
  const last = rowOf(routineId)?.last_error_at ?? 0;
  return now() < last + gap ? last + gap : null;
}

/** L183: sets a heavy routine to run at the subscription's reset, 10 minutes after the account's other waiting ones. */
export function deferForQuota(routineId: string, userId: string, until: number): number {
  const taken = q.all<{ due_at: number }>("SELECT due_at FROM routine_pacing WHERE kind = 'quota' AND user_id = ? AND routine_id <> ? AND due_at >= ?", userId, routineId, until).map((r) => r.due_at);
  let at = until;
  while (taken.some((x) => Math.abs(x - at) < QUOTA_STAGGER_MS)) at += QUOTA_STAGGER_MS;
  q.run("INSERT INTO routine_pacing (routine_id, attempts, due_at, kind, user_id) VALUES (?, 0, ?, 'quota', ?) ON CONFLICT(routine_id) DO UPDATE SET due_at = excluded.due_at, kind = 'quota', user_id = excluded.user_id, note = ''", routineId, at, userId);
  return at;
}

/** « Travail de nuit »: sets a heavy routine for the window's opening (a "quota" row marked "night": the previous version reads it too). */
export function deferForNight(routineId: string, userId: string, opensAt: number): void {
  q.run("INSERT INTO routine_pacing (routine_id, attempts, due_at, kind, user_id, note) VALUES (?, 0, ?, 'quota', ?, 'night') ON CONFLICT(routine_id) DO UPDATE SET due_at = excluded.due_at, kind = 'quota', user_id = excluded.user_id, note = 'night'", routineId, opensAt, userId);
}

/** Tries, quota and night windows that are due now: taken (their due time cleared), with what they are. */
export function takeDue(at = now()): { routineId: string; kind: "retry" | "quota" | "night"; attempt: number; note: string; dueAt: number }[] {
  const due = q.all<PacingRow>("SELECT * FROM routine_pacing WHERE due_at IS NOT NULL AND due_at <= ?", at);
  for (const r of due) {
    // A night window keeps the count of tries made: a failing heavy routine does not start over every night.
    if (r.kind === "quota" && r.note === "night") q.run("UPDATE routine_pacing SET due_at = NULL, kind = 'retry', note = '' WHERE routine_id = ?", r.routine_id);
    else if (r.kind === "quota") q.run("DELETE FROM routine_pacing WHERE routine_id = ?", r.routine_id);
    else q.run("UPDATE routine_pacing SET due_at = NULL WHERE routine_id = ?", r.routine_id);
  }
  return due.map((r) => ({ routineId: r.routine_id, kind: r.kind === "quota" ? (r.note === "night" ? "night" : "quota") : "retry", attempt: r.attempts, note: r.note, dueAt: r.due_at! }));
}

/** When the routine's next try or quota window is set (for the run log), or null. */
export const pendingTry = (routineId: string): { kind: string; at: number } | null => {
  const r = rowOf(routineId);
  return r?.due_at ? { kind: r.kind, at: r.due_at } : null;
};
