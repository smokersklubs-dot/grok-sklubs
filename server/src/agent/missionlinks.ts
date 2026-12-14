/**
 * §7 « Liens automatiques » (docs/experience/MISSIONS-CREATIONS.md): when a bot's turn works for a
 * mission — the mission created from this conversation, or linked to it — its tool calls are noted
 * in the mission activity, an approval it asks becomes a mission decision, a creation it renders
 * joins the mission, and a page/artifact it publishes or edits and a file it saves become links of
 * the mission. Everything here is best-effort by design: a trail must never break the action it
 * records (journal.ts already works that way).
 */
import { q } from "../db.js";
import { emit } from "../bus.js";
import type { ServerEvent } from "../shared.js";

export interface TurnMissionRef {
  id: string; user_id: string; created_by: string; rev: number; bot_id: string | null;
}

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);
let missionsTable: boolean | null = null;
function hasMissions(): boolean {
  if (missionsTable == null) {
    try {
      missionsTable = !!q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'missions'");
    } catch {
      missionsTable = false;
    }
  }
  return missionsTable;
}

function emitWork(userIds: string[], object: "mission" | "creation", id: string, rev: number, change: string, versionId?: string): void {
  const ev = { type: "work", object, id, rev, change, ...(versionId ? { versionId } : {}) };
  for (const u of new Set(userIds.filter(Boolean))) emit(u, ev as unknown as ServerEvent);
}

/** The mission this conversation (bot, generation, thread) works for: its origin, or a linked conversation/message/decision. */
export function resolveTurnMission(botId: string, generation: number, thread: number): TurnMissionRef | null {
  try {
    if (!hasMissions()) return null;
    const byOrigin = q.get<TurnMissionRef>(
      `SELECT id, user_id, created_by, rev, bot_id FROM missions
       WHERE bot_id = ? AND origin_bot_id = ? AND origin_generation = ? AND (origin_thread = ? OR origin_thread IS NULL)
       ORDER BY updated_at DESC LIMIT 1`,
      botId, botId, generation, thread,
    );
    if (byOrigin) return byOrigin;
    return q.get<TurnMissionRef>(
      `SELECT m.id, m.user_id, m.created_by, m.rev, m.bot_id FROM missions m
       JOIN work_links l ON l.object_kind = 'mission' AND l.object_id = m.id
       WHERE l.target_bot_id = ? AND l.target_generation = ? AND (l.target_thread = ? OR l.target_thread IS NULL)
       ORDER BY m.updated_at DESC LIMIT 1`,
      botId, generation, thread,
    ) ?? null;
  } catch {
    return null;
  }
}

/** Every tool call of a mission's turn lands in its activity (journal.ts hook; no revision bump, no SSE). */
export function noteMissionToolActivity(e: { userId: string; botId: string; tool: string; label: string; origin: string; generation?: number; thread?: number }): void {
  if (e.generation == null) return;
  try {
    const m = resolveTurnMission(e.botId, e.generation, e.thread ?? 0);
    if (!m) return;
    q.run(
      "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES ('mission', ?, ?, 'bot', ?, '', 'tool', ?, ?, ?)",
      m.id, m.rev, e.botId, clip(e.label, 200), JSON.stringify({ tool: e.tool, origin: e.origin }), Date.now(),
    );
  } catch { /* the trail never breaks the action */ }
}

/** An approval asked during a mission's turn becomes one of its decisions (store.ts approvals.create hook). */
export function linkApprovalDecision(approvalId: string, botId: string, generation: number, seq: number): void {
  try {
    if (!hasMissions()) return;
    const row = q.get<{ thread: number }>("SELECT thread FROM rows WHERE bot_id = ? AND generation = ? AND seq = ?", botId, generation, seq);
    const m = resolveTurnMission(botId, generation, row?.thread ?? 0);
    if (!m) return;
    const appr = q.get<{ tool: string }>("SELECT tool FROM approvals WHERE id = ?", approvalId);
    const inserted = q.run(
      "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, 'decision', ?, ?, ?, ?, ?, ?, ?)",
      m.id, approvalId, appr?.tool ?? "", botId, generation, row?.thread ?? 0, seq, Date.now(),
    ).changes > 0;
    if (!inserted) return;
    const rev = m.rev + 1;
    q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, Date.now(), m.id);
    q.run(
      "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES ('mission', ?, ?, 'bot', ?, '', 'decision', ?, ?, ?)",
      m.id, rev, botId, appr?.tool ?? approvalId, JSON.stringify({ approvalId }), Date.now(),
    );
    emitWork([m.user_id, m.created_by], "mission", m.id, rev, "decision");
  } catch { /* the trail never breaks the action */ }
}

/**
 * A page published/edited, an artifact created (a page under artifacts/) or a file saved during a
 * mission's turn joins the mission's links (pagetools.ts publishPage/page_edit, tools.ts file_save).
 * Once per (kind, ref): publishing again under the same name updates the page, it does not add a link.
 */
export function linkTurnObject(botId: string, generation: number, thread: number, kind: "page" | "file", ref: string, label: string): void {
  try {
    if (!hasMissions() || !ref) return;
    const m = resolveTurnMission(botId, generation, thread);
    if (!m) return;
    const inserted = q.run(
      "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, ?, ?, ?, ?, ?, ?, NULL, ?)",
      m.id, kind, ref, clip(label, 200), botId, generation, thread, Date.now(),
    ).changes > 0;
    if (!inserted) return;
    const rev = m.rev + 1;
    q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, Date.now(), m.id);
    q.run(
      "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES ('mission', ?, ?, 'bot', ?, '', 'linked', ?, ?, ?)",
      m.id, rev, botId, ref, JSON.stringify({ linkKind: kind }), Date.now(),
    );
    emitWork([m.user_id, m.created_by], "mission", m.id, rev, "linked");
  } catch { /* the trail never breaks the action */ }
}

/** A creation rendered during a mission's turn joins that mission when it has none yet (creation_render hook). */
export function assignCreationToTurnMission(creationId: string, botId: string, generation: number, thread: number): void {
  try {
    if (!hasMissions()) return;
    const m = resolveTurnMission(botId, generation, thread);
    if (!m) return;
    const upd = q.run("UPDATE creations SET mission_id = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND mission_id IS NULL", m.id, Date.now(), creationId);
    if (!upd.changes) return;
    const c = q.get<{ rev: number; created_by: string | null }>("SELECT rev, created_by FROM creations WHERE id = ?", creationId);
    if (!c) return;
    q.run(
      "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES ('creation', ?, ?, 'bot', ?, '', 'updated', ?, ?, ?)",
      creationId, c.rev, botId, m.id, JSON.stringify({ missionId: m.id }), Date.now(),
    );
    const owner = q.get<{ user_id: string }>("SELECT user_id FROM bots WHERE id = ?", botId)?.user_id;
    emitWork([owner ?? "", c.created_by ?? ""], "creation", creationId, c.rev, "updated");
  } catch { /* the trail never breaks the action */ }
}
