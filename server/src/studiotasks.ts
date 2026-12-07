import { randomUUID } from "node:crypto";
import { q } from "./db.js";
import { bots, users, type BotRecord, type UserRecord } from "./store.js";

/**
 * Long studio jobs other than the MP4 export: voice cleaning, reading a rush with Whisper (word timings, up to
 * 5 minutes) and finding the cuts of a rush. Same mechanism as the export queue (studioqueue.ts): one SQLite row per
 * job, a lease renewed every 20 s while the desktop works, an expired lease (the server stopped) puts the job back
 * in the queue, and after three interrupted attempts it fails with a card the user can retry. One job per bot at a
 * time, two on the server; a user has at most one job of a kind in progress (the limits the synchronous requests
 * had). Cancelling clears the lease, aborts the desktop command, and the late result is ignored.
 */
export const studioTaskKinds = ["clean", "rush", "rough", "stock", "pacing"] as const;
export type StudioTaskKind = (typeof studioTaskKinds)[number];
type State = "queued" | "working" | "ready" | "failed" | "cancelled";
/** Why a job failed, for the editor's message in the user's language (studio.job.error.*). */
export type StudioTaskCode = "interrupted" | "desktop" | "stale" | "failed" | "removed";
interface TaskRow {
  id: string; bot: string; generation: number; user_id: string; kind: StudioTaskKind; key: string; input: string; locale: string;
  state: State; stage: string; lease: string | null; expires: number; attempts: number; estimate: number;
  result: string | null; error: string | null; code: StudioTaskCode | null; created: number; started: number; updated: number;
}
export interface StudioTaskContext {
  bot: BotRecord;
  user: UserRecord;
  locale: string;
  signal: AbortSignal;
  /** The step shown under the progress bar (studio.job.stage.*). */
  stage: (stage: string) => void;
  /** False once the job was cancelled or taken by another attempt: nothing may be saved then. */
  stillOwned: () => boolean;
}
export class StudioTaskError extends Error {
  constructor(message: string, readonly code: StudioTaskCode = "failed") { super(message); }
}
type Runner = (input: any, ctx: StudioTaskContext) => Promise<unknown>;

const LEASE_MS = 90_000, MAX_RUNNING = 2, MAX_ATTEMPTS = 3;
const runners = new Map<StudioTaskKind, Runner>();
const active = new Map<string, AbortController>();
const get = (id: string) => q.get<TaskRow>("SELECT * FROM studio_tasks WHERE id=?", id);

export function studioTaskStatus(row: TaskRow) {
  const ahead = row.state === "queued" ? q.get<{ n: number }>(
    "SELECT count(*) n FROM studio_tasks WHERE state IN ('queued','working') AND (updated<? OR (updated=? AND rowid<(SELECT rowid FROM studio_tasks WHERE id=?)))",
    row.updated, row.updated, row.id)!.n : 0;
  return {
    id: row.id, kind: row.kind, key: row.key, state: row.state, stage: row.stage, ahead,
    input: JSON.parse(row.input) as Record<string, unknown>,
    estimate: row.estimate, startedAt: row.started || null, elapsed: row.started ? Math.max(0, Date.now() - row.started) / 1000 : 0,
    result: row.result ? JSON.parse(row.result) as unknown : undefined,
    error: row.error ?? undefined, code: row.code ?? undefined,
  };
}
export type StudioTaskStatus = ReturnType<typeof studioTaskStatus>;

export function registerStudioTaskRunner(kind: StudioTaskKind, run: Runner) {
  runners.set(kind, run);
}

/**
 * Queues a job, or gives back the one already queued or working for the same thing (same bot, kind and key), so
 * asking twice, or coming back to the page, never runs it twice. `busy` is the message when the user already has
 * another job of this kind in progress.
 */
export function enqueueStudioTask(bot: BotRecord, user: UserRecord, kind: StudioTaskKind, key: string,
  input: Record<string, unknown>, estimate: number, busy: string) {
  const job = q.tx(() => {
    const same = q.get<TaskRow>(`SELECT * FROM studio_tasks WHERE bot=? AND generation=? AND kind=? AND key=? AND input=?
      AND state IN ('queued','working') ORDER BY created DESC LIMIT 1`, bot.id, bot.generation, kind, key, JSON.stringify(input));
    if (same) return studioTaskStatus(same);
    const other = q.get<{ n: number }>("SELECT count(*) n FROM studio_tasks WHERE user_id=? AND kind=? AND state IN ('queued','working')",
      user.id, kind)!.n;
    if (other) throw new StudioTaskError(busy);
    const id = randomUUID(), now = Date.now();
    q.run(`INSERT INTO studio_tasks(id,bot,generation,user_id,kind,key,input,locale,estimate,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      id, bot.id, bot.generation, user.id, kind, key, JSON.stringify(input), user.locale, Math.round(estimate), now, now);
    return studioTaskStatus(get(id)!);
  });
  queueMicrotask(drainStudioTasks);
  return job;
}

/** A job of this bot (its current conversation generation), or null: another account's id reads as not found. */
export function ownedStudioTask(bot: BotRecord, id: string) {
  const row = get(id);
  return row && row.bot === bot.id && row.generation === bot.generation && row.user_id === bot.userId ? row : null;
}

/** The latest jobs of a kind for this bot (and key), newest first: what the editor shows when the user comes back. */
export function listStudioTasks(bot: BotRecord, kind: StudioTaskKind, key?: string) {
  return q.all<TaskRow>(`SELECT * FROM studio_tasks WHERE bot=? AND generation=? AND kind=? ${key === undefined ? "" : "AND key=?"}
    ORDER BY created DESC, rowid DESC LIMIT 10`, bot.id, bot.generation, kind, ...(key === undefined ? [] : [key])).map(studioTaskStatus);
}

/** Stops a queued or working job. A finished job stays as it is. */
export function cancelStudioTask(row: TaskRow) {
  const changed = q.run(`UPDATE studio_tasks SET state='cancelled', lease=NULL, expires=0, stage='', updated=? WHERE id=? AND state IN ('queued','working')`,
    Date.now(), row.id).changes;
  if (changed) active.get(row.id)?.abort();
  return studioTaskStatus(get(row.id)!);
}

/** Forgets a finished job (its result was applied or dismissed). A job in progress is cancelled first. */
export function forgetStudioTask(row: TaskRow) {
  cancelStudioTask(row);
  q.run("DELETE FROM studio_tasks WHERE id=?", row.id);
}

export function claimStudioTask(now = Date.now()) {
  return q.tx(() => {
    q.run("UPDATE studio_tasks SET state='queued', lease=NULL WHERE state='working' AND expires<=?", now);
    if (q.get<{ n: number }>("SELECT count(*) n FROM studio_tasks WHERE state='working'")!.n >= MAX_RUNNING) return;
    const next = q.get<TaskRow>(`SELECT * FROM studio_tasks j WHERE state='queued'
      AND NOT EXISTS(SELECT 1 FROM studio_tasks r WHERE r.bot=j.bot AND r.state='working') ORDER BY updated, rowid LIMIT 1`);
    if (!next) return;
    const lease = randomUUID();
    q.run("UPDATE studio_tasks SET state='working', attempts=attempts+1, lease=?, expires=?, started=? WHERE id=?",
      lease, now + LEASE_MS, now, next.id);
    return get(next.id)!;
  });
}

function settle(job: TaskRow, result: unknown, error: StudioTaskError | null) {
  q.run(`UPDATE studio_tasks SET state=?, result=?, error=?, code=?, stage='', lease=NULL, expires=0, updated=? WHERE id=? AND lease=?`,
    error ? "failed" : "ready", error ? null : JSON.stringify(result ?? null), error?.message ?? null, error?.code ?? null,
    Date.now(), job.id, job.lease);
}

/** Starts as many queued jobs as the server allows; called at start-up, every 15 s and after each job. */
export function drainStudioTasks() {
  while (active.size < MAX_RUNNING) {
    const job = claimStudioTask();
    if (!job) return;
    const abort = new AbortController();
    active.set(job.id, abort);
    const owned = () => get(job.id)?.lease === job.lease && bots.byId(job.bot)?.generation === job.generation;
    const timer = setInterval(() => {
      q.run("UPDATE studio_tasks SET expires=? WHERE id=? AND lease=?", Date.now() + LEASE_MS, job.id, job.lease);
      if (!owned()) abort.abort();
    }, 20_000);
    timer.unref();
    void (async () => {
      const bot = bots.byId(job.bot), user = users.byId(job.user_id), run = runners.get(job.kind);
      if (!bot || !user || bot.userId !== user.id || bot.generation !== job.generation || bot.hidden || bot.kind !== "agent")
        throw new StudioTaskError("Ce montage n’est plus disponible.", "removed");
      if (!run) throw new StudioTaskError("Ce travail n’est pas disponible sur ce serveur.", "desktop");
      if (job.attempts > MAX_ATTEMPTS)
        throw new StudioTaskError("Le serveur a redémarré plusieurs fois pendant ce travail. Relance-le.", "interrupted");
      return run(JSON.parse(job.input), {
        bot, user, locale: job.locale, signal: abort.signal, stillOwned: owned,
        stage: stage => { q.run("UPDATE studio_tasks SET stage=? WHERE id=? AND lease=?", stage.slice(0, 40), job.id, job.lease); },
      });
    })()
      .then(
        result => { if (owned()) settle(job, result, null); },
        error => {
          if (!owned()) return;
          settle(job, null, error instanceof StudioTaskError ? error
            : new StudioTaskError(error instanceof Error && error.message ? error.message : "Le travail n’a pas abouti. Réessaie."));
        },
      )
      .catch(e => console.error("[studio task]", job.id, String(e)))
      .finally(() => {
        clearInterval(timer);
        active.delete(job.id);
        drainStudioTasks();
      });
  }
}

let started = false;
/** Resumes the queue after a restart and keeps it moving; finished jobs are forgotten after a week. */
export function startStudioTasks() {
  if (started) return;
  started = true;
  const sweep = () => q.run("DELETE FROM studio_tasks WHERE state IN ('ready','failed','cancelled') AND updated<?", Date.now() - 7 * 86400_000);
  sweep();
  drainStudioTasks();
  setInterval(drainStudioTasks, 15_000).unref();
  setInterval(sweep, 6 * 3600_000).unref();
}
