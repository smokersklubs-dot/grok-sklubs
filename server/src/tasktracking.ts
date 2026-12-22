import { tr } from "./i18n.js";
import { q } from "./db.js";
import { bots, clip, now, rows, users, type BotRecord } from "./store.js";
import { attachmentAt } from "./computer.js";
import { memberOfThread } from "./memberchats.js";
import { shares } from "./workspaces.js";
import { fail } from "./routeinput.js";
import type { Task } from "./shared.js";
import { planOf } from "./taskplan.js";
const slotFields = (id: string) => { const p = planOf(id); return { start: p.start, end: p.end, ownerPlanned: !!p.ownerAt }; };

// Additive private metadata for the native task list. No copies of prompts, tool arguments or file contents.
q.run(`CREATE TABLE IF NOT EXISTS task_continuity (
  task TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL, thread INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 0,
  next TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL DEFAULT '',
  deadline INTEGER, draft TEXT, resume INTEGER, job INTEGER, alert INTEGER, checked INTEGER, scheduled_at INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS task_due ON task_continuity(resume) WHERE resume IS NOT NULL");
q.run(`CREATE TABLE IF NOT EXISTS task_history (
 id INTEGER PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, at INTEGER NOT NULL,
 state TEXT NOT NULL,note TEXT NOT NULL,seq INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS task_history_by_task ON task_history(task,id)");
export const STALE = 72 * 3600_000;
export type Track = {
  id: string;
  bot_id: string;
  title: string;
  state: Task["state"];
  note: string;
  updated_at: number;
  generation: number | null;
  thread: number | null;
  rev: number | null;
  next: string | null;
  reason: string | null;
  proof: string | null;
  deadline: number | null;
  draft: string | null;
  resume: number | null;
  job: number | null;
  alert: number | null;
  checked: number | null;
  scheduled_at: number | null;
  jobStatus: string | null;
};
export const selectTasks = `SELECT t.*,c.generation,c.thread,c.rev,c.next,c.reason,c.proof,c.deadline,c.draft,c.resume,c.job,
 c.alert,c.checked,c.scheduled_at,j.status jobStatus FROM tasks t JOIN bots b ON b.id=t.bot_id
 LEFT JOIN task_continuity c ON c.task=t.id LEFT JOIN bot_queue j ON j.id=c.job AND j.bot_id=t.bot_id`;
export function privateTask(bot: BotRecord, r: Track) {
  return (
    !bot.hidden &&
    bot.kind === "agent" &&
    !shares.of(bot.id) &&
    (r.generation === null || r.generation === bot.generation) &&
    !memberOfThread(bot, r.thread ?? 0)
  );
}
export function event(id: string, state: string, note: string, seq: number | null = null, at = now()) {
  q.run("INSERT INTO task_history(task,at,state,note,seq) VALUES (?,?,?,?,?)", id, at, state, clip(note, 500), seq);
}
export function recordTask(task: Task, bot: BotRecord, thread: number, args: Record<string, unknown>) {
  q.run("INSERT OR IGNORE INTO task_continuity(task,generation,thread) VALUES (?,?,?)", task.id, bot.generation, thread);
  const optional = (k: string) => (typeof args[k] === "string" ? clip(String(args[k]).trim(), 500) : null);
  const updated = q.run(
    `UPDATE task_continuity SET next=coalesce(?,next),reason=?,proof=?,checked=NULL,
     resume=CASE WHEN ?='working' THEN resume ELSE NULL END,rev=rev+1 WHERE task=? AND generation=? AND thread=?`,
    optional("next"),
    optional("blocker") ?? "",
    optional("evidence") ?? "",
    task.state,
    task.id,
    bot.generation,
    thread,
  );
  if (updated.changes) event(task.id, task.state, task.note);
}
export function canUpdateTask(id: string, bot: BotRecord, thread: number) {
  const c = q.get<{ generation: number; thread: number }>("SELECT generation,thread FROM task_continuity WHERE task=?", id);
  return !c || (c.generation === bot.generation && c.thread === thread);
}

// Retain references to the observed steps in the same turn. Details and files stay in the original conversation.
export function captureTurn(bot: BotRecord, thread: number, since: number, failed: boolean, scheduled?: string) {
  const links = q.all<{ id: string }>(
    `SELECT t.id FROM tasks t JOIN task_continuity c ON c.task=t.id
    WHERE t.bot_id=? AND c.thread=? AND c.generation=? AND (t.updated_at>=? OR t.id=?)`,
    bot.id,
    thread,
    bot.generation,
    since,
    scheduled ?? "",
  );
  if (!links.length || memberOfThread(bot, thread)) return;
  const steps = q
    .all<{ seq: number; tool: string; status: string; at: number }>(
      `SELECT seq, json_extract(body,'$.tool') tool,
     json_extract(body,'$.status') status,created_at at FROM rows WHERE bot_id=? AND generation=? AND thread=?
     AND kind='step' AND created_at>=? ORDER BY seq DESC LIMIT 50`,
      bot.id,
      bot.generation,
      thread,
      since,
    )
    .reverse();
  for (const { id } of links) {
    for (const s of steps) event(id, "step", s.tool + " · " + s.status, s.seq, s.at);
    if (failed) event(id, "interrupted", "");
  }
}

export function cancelTaskPlans(botId: string) {
  return Number(
    q.run(
      "UPDATE task_continuity SET resume=NULL,rev=rev+1 WHERE resume IS NOT NULL AND task IN (SELECT id FROM tasks WHERE bot_id=?)",
      botId,
    ).changes,
  );
}
export function records(owner: string) {
  const maps = new Map<string, BotRecord>();
  const result = [];
  for (const r of q.all<Track>(
    selectTasks +
      ` WHERE b.user_id=? AND b.hidden=0 AND (t.state!='done' OR c.task IS NOT NULL)
   ORDER BY (t.state='done'),t.updated_at DESC`,
    owner,
  )) {
    const bot = maps.get(r.bot_id) ?? bots.byId(r.bot_id);
    if (!bot) continue;
    maps.set(bot.id, bot);
    if (!privateTask(bot, r)) continue;
    result.push({
      id: r.id,
      bot: bot.id,
      thread: r.thread ?? 0,
      title: r.title,
      note: r.note,
      updated: r.updated_at,
      rev: r.rev ?? 0,
      state: r.state,
      next: r.next ?? "",
      reason: r.reason ?? "",
      proof: r.proof ?? "",
      due: r.deadline,
      draft: r.draft,
      resume: r.resume,
      checked: r.checked,
      queue: r.jobStatus,
      stale: r.state === "working" && r.updated_at <= now() - STALE,
      ...slotFields(r.id),
    });
  }
  return result;
}
export function owned(owner: string, id: string) {
  const r = q.get<Track>(selectTasks + " WHERE t.id=? AND b.user_id=?", id, owner);
  const bot = r && bots.byId(r.bot_id);
  if (!r || !bot || !privateTask(bot, r)) return fail(404, "Task unavailable.");
  return { r, bot };
}
export function history(owner: string, id: string) {
  const { r, bot } = owned(owner, id);
  const entries = q.all<{ state: string; note: string; seq: number | null; at: number }>(
    `SELECT state,note,seq,at FROM task_history WHERE task=? ORDER BY id DESC LIMIT 100`,
    r.id,
  );
  // Only link files from the same thread, directly adjacent to a recorded work period.
  const files: { seq: number; paths: string[]; missing: string[]; empty: string[] }[] = [];
  let budget = 24;
  for (const hit of q.all<{ seq: number }>(
    `SELECT seq FROM rows WHERE bot_id=? AND generation=? AND thread=? AND kind='card'
    AND json_extract(body,'$.card.type')='files' AND EXISTS (SELECT 1 FROM task_history h WHERE h.task=? AND h.state='step'
    AND rows.created_at BETWEEN h.at AND h.at+60000) ORDER BY seq DESC LIMIT 10`,
    bot.id,
    bot.generation,
    r.thread ?? 0,
    id,
  )) {
    const v = rows.get(bot.id, bot.generation, hit.seq);
    if (v?.body.kind === "card" && v.body.card.type === "files" && v.body.card.status === "available") {
      const paths = v.body.card.files
        .filter((f) => f.change !== "deleted")
        .map((f) => f.path)
        .slice(0, 20);
      const missing: string[] = [],
        empty: string[] = [];
      for (const p of paths) {
        if (!p.startsWith("files/") || p.split("/").includes("..") || budget <= 0) continue;
        budget--;
        const file = attachmentAt(bot.id, p.slice(6));
        if (!file) missing.push(p);
        else if (file.size === 0) empty.push(p);
      }
      if (paths.length) files.push({ seq: hit.seq, paths, missing, empty });
    }
  }
  // Other lanes can hold this bot too. Link only live decisions the owner may open.
  const decisions = q.all<{thread:number;seq:number;at:number}>(`
    WITH waits AS MATERIALIZED (SELECT bot_id,state FROM paused WHERE bot_id=? AND json_valid(state) UNION ALL
      SELECT bot_id,state FROM lane_paused WHERE bot_id=? AND json_valid(state))
    SELECT coalesce(json_extract(w.state,'$.thread'),0) thread,a.seq,a.created_at at
    FROM waits w JOIN approvals a ON a.bot_id=w.bot_id AND a.id=json_extract(w.state,'$.approvalId')
    WHERE a.generation=? AND a.status='pending' ORDER BY a.created_at`, bot.id,bot.id,bot.generation)
    .filter(x => !memberOfThread(bot,x.thread));
  return { entries, files, decisions };
}

// Recheck at execution time, including after a queue replay or subscription hold.
export function scheduleCurrent(bot: BotRecord, thread: number, id: string, job: number | undefined) {
  const r = q.get<Track>(selectTasks + " WHERE t.id=? AND t.bot_id=?", id, bot.id);
  if (!r || r.job !== job || r.thread !== thread || r.state !== "working" || !privateTask(bot, r)) return false;
  if (
    !r.scheduled_at ||
    now() - r.scheduled_at > 3600000 ||
    q.get("SELECT 1 FROM approvals WHERE bot_id=? AND generation=? AND status='pending'", bot.id, bot.generation)
  ) {
    const msg = tr(users.localeOf(bot.userId), "Review the missed schedule or pending decision.");
    q.run("UPDATE task_continuity SET reason=?,rev=rev+1 WHERE task=?", msg, id);
    event(id, "blocked", msg);
    return false;
  }
  return true;
}
