import { q } from "./db.js";
import { now } from "./store.js";

/**
 * When a tracked task is planned: an optional time slot (the moment it is meant to be done, e.g. a revision block
 * on Tuesday 18:00–20:00) next to the existing deadline (task_continuity.deadline). Additive, private to the task.
 * `owner_at`: the owner changed this task's due date or slot themselves. A bot then keeps them as they are: when it
 * re-plans, it moves what it planned, never what the owner set.
 */
q.run(`CREATE TABLE IF NOT EXISTS task_plan (
  task TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  starts_at INTEGER, ends_at INTEGER, owner_at INTEGER)`);

export const PLAN_HORIZON = 730 * 86_400_000;
export const MAX_SLOT = 24 * 3_600_000;

export type TaskPlan = { start: number | null; end: number | null; ownerAt: number | null };

export function planOf(task: string): TaskPlan {
  const r = q.get<{ starts_at: number | null; ends_at: number | null; owner_at: number | null }>("SELECT starts_at,ends_at,owner_at FROM task_plan WHERE task=?", task);
  return { start: r?.starts_at ?? null, end: r?.ends_at ?? null, ownerAt: r?.owner_at ?? null };
}

/** A slot is both ends or neither; it ends after it starts, lasts at most a day, within two years. */
export function slotProblem(start: number | null, end: number | null, at = now()): string | null {
  if ((start === null) !== (end === null)) return "Give both the start and the end of the slot, or neither.";
  if (start === null || end === null) return null;
  if (end <= start) return "The slot must end after it starts.";
  if (end - start > MAX_SLOT) return "A slot lasts at most 24 hours: split longer work into several tasks.";
  if (start < at - 86_400_000 || start > at + PLAN_HORIZON) return "Check the date of the slot.";
  return null;
}

export function setSlot(task: string, start: number | null, end: number | null, byOwner: boolean, at = now()) {
  q.run(
    `INSERT INTO task_plan(task,starts_at,ends_at,owner_at) VALUES (?,?,?,?)
     ON CONFLICT(task) DO UPDATE SET starts_at=excluded.starts_at,ends_at=excluded.ends_at,owner_at=coalesce(excluded.owner_at,task_plan.owner_at)`,
    task, start, end, byOwner ? at : null,
  );
}

/** The owner changed the task's plan (its due date or slot): bots keep it as it is from now on. */
export function markOwnerPlan(task: string, at = now()) {
  q.run("INSERT INTO task_plan(task,owner_at) VALUES (?,?) ON CONFLICT(task) DO UPDATE SET owner_at=excluded.owner_at", task, at);
}

/** A moment given to a bot tool: ISO 8601 with an explicit offset or Z (so the user's time zone is never guessed). */
export function parseMoment(v: unknown): number | null | "invalid" {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v.trim())) return "invalid";
  const t = Date.parse(v.trim());
  return Number.isFinite(t) ? t : "invalid";
}
