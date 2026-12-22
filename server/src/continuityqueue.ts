import { q } from "./db.js";
import { audit, bots, botQueue, clip, now, paused, redactSecrets, rows, type BotRecord } from "./store.js";
import { memberOfThread } from "./memberchats.js";
import { pauses } from "./pauses.js";
import { shares } from "./workspaces.js";
import { threadOf, type Trigger } from "./agent/turn-request.js";
import { fail } from "./routeinput.js";

const DAY = 86_400_000;
type Job = { id: number; bot_id: string; created_at: number; status: string; trigger: string; gen: number | null };
export type Dispatch = (id: number, botId: string, trigger: Trigger) => void;

q.run(`CREATE TABLE IF NOT EXISTS continuity_queue (
 job INTEGER PRIMARY KEY REFERENCES bot_queue(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL)`);

// Keep the existing queue id. This marker never grants approval or changes a trigger's author.
export function markDeferred(id: number, generation: number) {
  q.run(
    "INSERT OR IGNORE INTO continuity_queue(job,generation) SELECT id,? FROM bot_queue WHERE id=? AND status='deferred'",
    generation,
    id,
  );
}
/** An end-review lease is stale when the generation moved, a newer message landed, or its check row is gone (then cleaned up). */
export function endReviewIsStale(botId: string, generation: number, thread: number, endReview: { lease: number; generation: number; anchor: number }): boolean {
  const latest = rows.recentMessages(botId, generation, 1, thread).at(-1)?.seq ?? 0;
  if (generation !== endReview.generation || latest !== endReview.anchor || !q.get("SELECT 1 FROM end_checks WHERE bot_id = ? AND thread = ? AND updated_at = ?", botId, thread, endReview.lease)) {
    q.run("DELETE FROM end_checks WHERE bot_id = ? AND thread = ? AND updated_at = ?", botId, thread, endReview.lease);
    return true;
  }
  return false;
}
function parse(raw: string): Trigger | null {
  try {
    const t = JSON.parse(raw);
    return t && typeof t.kind === "string" ? t : null;
  } catch {
    return null;
  }
}
function reviewable(t: Trigger) {
  return t.kind === "user" ? !t.member && !t.api && !t.goal && !t.channel : t.kind === "bot" && !t.ask && !t.missionTask;
}
function privateThread(bot: BotRecord, thread: number) {
  return !bot.hidden && !shares.of(bot.id) && !memberOfThread(bot, thread);
}
const query =
  "SELECT q.id,q.bot_id,q.created_at,q.status,q.trigger,m.generation gen FROM bot_queue q LEFT JOIN continuity_queue m ON m.job=q.id";
export function waitForReview(id: number, bot: BotRecord, t: Trigger, at = now()) {
  if (!reviewable(t) || !privateThread(bot, threadOf(t))) return false;
  const row = q.get<Job>(query + " WHERE q.id=? AND q.bot_id=? AND q.status='deferred'", id, bot.id);
  if (!row || (row.created_at > at - DAY && (row.gen === null || row.gen === bot.generation))) return false;
  markDeferred(id, bot.generation);
  return !!q.run("UPDATE bot_queue SET status='review' WHERE id=? AND status='deferred'", id).changes;
}

export function waitingItems(owner: string) {
  const approvals = q.all<{ bot: string; th: number; seq: number; at: number; id: string }>(
    `
    WITH waits AS MATERIALIZED (SELECT bot_id, state FROM paused WHERE json_valid(state) UNION ALL SELECT bot_id,state FROM lane_paused WHERE json_valid(state))
    SELECT b.id bot,COALESCE(json_extract(w.state,'$.thread'),0) th,a.seq,a.created_at at,a.id
    FROM bots b JOIN waits w ON w.bot_id=b.id JOIN approvals a ON a.bot_id=b.id AND a.id=json_extract(w.state,'$.approvalId')
    WHERE b.user_id=? AND b.hidden=0 AND a.generation=b.generation AND a.status='pending'`,
    owner,
  );
  const items = new Map<
    string,
    {
      bot: string;
      thread: number;
      seq: number;
      at: number;
      count: number;
      entries: { id: number; at: number; kind: string; text: string; held: boolean; canRun: boolean }[];
    }
  >();
  const byBot = new Map<string, BotRecord>();
  for (const row of q.all<Job>(
    query +
      " JOIN bots b ON b.id=q.bot_id WHERE b.user_id=? AND b.hidden=0 AND q.status IN ('deferred','review') ORDER BY q.id",
    owner,
  )) {
    const t = parse(row.trigger);
    if (!t) continue;
    const bot = byBot.get(row.bot_id) ?? bots.byId(row.bot_id);
    if (!bot) continue;
    byBot.set(bot.id, bot);
    const thread = threadOf(t);
    if (!privateThread(bot, thread)) continue;
    const a = approvals.find((x) => x.bot === bot.id && x.th === thread);
    const key = bot.id + "~" + thread;
    const g = items.get(key) ?? {
      bot: bot.id,
      thread,
      seq: a?.seq ?? 0,
      at: a?.at ?? row.created_at,
      count: 0,
      entries: [] as { id: number; at: number; kind: string; text: string; held: boolean; canRun: boolean }[],
    };
    g.count++;
    if (reviewable(t) && (t.kind === "bot" || t.kind === "user")) {
      const current = row.gen === null || row.gen === bot.generation;
      g.entries.push({
        id: row.id,
        at: row.created_at,
        kind: t.kind,
        text: current ? clip(redactSecrets(owner, String(t.text ?? "")), 360) : "",
        held: row.status === "review",
        canRun: current && !a && row.status === "review",
      });
    }
    items.set(key, g);
  }
  return [...items.values()];
}

// A deliberate owner choice for one row, never "allow all". Re-read inside the write lock.
export function reviewWaiting(owner: string, id: number, action: unknown, dispatch: Dispatch) {
  if (!Number.isSafeInteger(id) || (action !== "dismiss" && action !== "resume")) return fail(400, "Invalid action.");
  const job = q.tx(() => {
    const row = q.get<Job>(
      query + " JOIN bots b ON b.id=q.bot_id WHERE q.id=? AND b.user_id=? AND q.status IN ('review','deferred')",
      id,
      owner,
    );
    if (!row) return fail(404, "Request unavailable.");
    const bot = bots.byId(row.bot_id),
      t = parse(row.trigger);
    if (!bot || !t || !reviewable(t) || !privateThread(bot, threadOf(t))) return fail(404, "Request unavailable.");
    if (action === "resume") {
      if (
        row.status !== "review" ||
        row.gen !== bot.generation ||
        pauses.of(bot) ||
        paused.lanes<{ thread: number }>(bot.id).some((p) => (p.state.thread ?? 0) === threadOf(t))
      )
        return fail(409, "Check the pending decisions or the conversation first.");
      botQueue.replace(id, t);
    } else botQueue.done(id);
    audit(owner, "system", action === "resume" ? "Resumed one held request" : "Dismissed one held request", bot.id);
    return { bot: bot.id, t };
  });
  if (action === "resume") dispatch(id, job.bot, job.t);
}

// The row stays durable across an approval. A dismissed row must never be resubmitted from the in-memory list.
export function releaseDeferred(
  bot: BotRecord,
  waiting: Trigger[],
  jobs: WeakMap<Trigger, number>,
  live: Set<number>,
  enqueue: (bot: string, t: Trigger) => void,
  dispatch: Dispatch,
) {
  for (const t of waiting) {
    const id = jobs.get(t);
    if (id === undefined) {
      enqueue(bot.id, t);
      continue;
    }
    live.delete(id);
    if (botQueue.status(id) !== "deferred" || waitForReview(id, bot, t)) continue;
    botQueue.replace(id, t);
    dispatch(id, bot.id, t);
  }
}
