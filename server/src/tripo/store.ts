/** The server's Tripo task store: SQLite table tripo_tasks (migration 033). Records are kept, never deleted. */
import { q } from "../db.js";
import type { TaskRecord, TaskStore } from "./service.js";

const parse = (r: { doc: string } | undefined): TaskRecord | undefined => (r ? (JSON.parse(r.doc) as TaskRecord) : undefined);

export const sqliteTaskStore: TaskStore = {
  insert(r) {
    q.run("INSERT INTO tripo_tasks (id, request_hash, attempt, character, mode, state, tripo_task_id, credits_consumed, cost_amount, created_at, updated_at, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      r.id, r.requestHash, r.attempt, r.character, r.mode, r.state, r.tripoTaskId, r.creditsConsumed, r.costAmount, r.createdAt, r.updatedAt, JSON.stringify(r));
  },
  update(id, patch) {
    return q.tx(() => {
      const cur = parse(q.get<{ doc: string }>("SELECT doc FROM tripo_tasks WHERE id = ?", id));
      if (!cur) throw new Error(`unknown Tripo task ${id}`);
      const next = { ...cur, ...patch };
      q.run("UPDATE tripo_tasks SET state = ?, tripo_task_id = ?, credits_consumed = ?, cost_amount = ?, updated_at = ?, doc = ? WHERE id = ?",
        next.state, next.tripoTaskId, next.creditsConsumed, next.costAmount, next.updatedAt, JSON.stringify(next), id);
      return next;
    });
  },
  get(id) { return parse(q.get<{ doc: string }>("SELECT doc FROM tripo_tasks WHERE id = ?", id)); },
  list() { return q.all<{ doc: string }>("SELECT doc FROM tripo_tasks ORDER BY created_at ASC, rowid ASC").map((r) => parse(r)!); },
};
