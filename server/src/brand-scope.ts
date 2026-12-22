import type { Context } from "hono";
import { db, q } from "./db.js";
import { fail } from "./routeinput.js";
import { bots, sections, type BotRecord, type UserRecord } from "./store.js";

/**
 * Settings → Pages. Unassigned bots retain the account's existing rows. A project starts
 * empty and never falls back to another space, even before its owner sets up its kit.
 * Separate additive partitions also keep older servers from mistaking project data for
 * account-wide instructions on rollback. The projects that existed before these partitions
 * keep, once, what their bots already used (the account's kit, validated facts and journal): an update takes nothing
 * away. What still waits for the owner stays in one place; a copy counts once in the account's limits.
 */
const hasTable = (name: string) => !!q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);
const upgrading = !hasTable("project_brand");
q.tx(() => {
db.exec(`
  CREATE TABLE IF NOT EXISTS project_brand (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section_id TEXT NOT NULL REFERENCES bot_sections(id) ON DELETE CASCADE,
    data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, section_id)
  );
  CREATE TABLE IF NOT EXISTS project_facts (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section_id TEXT NOT NULL REFERENCES bot_sections(id) ON DELETE CASCADE,
    text TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'proposed', proposed_by_bot TEXT NOT NULL DEFAULT '', proposed_by_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, validated_at INTEGER, validated_by TEXT, retracted_at INTEGER, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS project_facts_scope ON project_facts(user_id, section_id, status);
  CREATE TABLE IF NOT EXISTS project_design_journal (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section_id TEXT NOT NULL REFERENCES bot_sections(id) ON DELETE CASCADE,
    topic TEXT NOT NULL, decision TEXT NOT NULL, why TEXT NOT NULL DEFAULT '',
    by_kind TEXT NOT NULL, bot_id TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS project_journal_scope ON project_design_journal(user_id, section_id, created_at);
`);
  if (!hasTable("bot_sections")) return;
  // A fact proposed by a bot that works in a project waits there: approved in the account's space, it would not reach that
  // bot. At every start: also the ones left behind by the first copy, and those of a bot moved into a project since.
  if (hasTable("validated_facts") && hasTable("bots")) {
    const waiting = "f.status = 'proposed' AND b.id = f.proposed_by_bot AND b.user_id = f.user_id AND b.section_id IS NOT NULL";
    q.run(`INSERT OR IGNORE INTO project_facts (id, user_id, section_id, text, category, source, status, proposed_by_bot, proposed_by_name, created_at, validated_at, validated_by, retracted_at, updated_at)
      SELECT f.id, f.user_id, b.section_id, f.text, f.category, f.source, f.status, f.proposed_by_bot, f.proposed_by_name, f.created_at, f.validated_at, f.validated_by, f.retracted_at, f.updated_at
      FROM validated_facts f JOIN bots b ON ${waiting} JOIN bot_sections s ON s.id = b.section_id AND s.user_id = f.user_id
      WHERE NOT EXISTS (SELECT 1 FROM project_facts p WHERE p.user_id = f.user_id AND p.section_id = b.section_id AND p.text = f.text)`);
    q.run(`DELETE FROM validated_facts WHERE id IN (SELECT f.id FROM validated_facts f JOIN bots b ON ${waiting} JOIN project_facts p ON p.user_id = f.user_id AND p.section_id = b.section_id AND p.text = f.text)`);
  }
  if (!upgrading) return;
  if (hasTable("user_brand")) q.run(`INSERT INTO project_brand (user_id, section_id, data, updated_at)
    SELECT b.user_id, s.id, b.data, b.updated_at FROM user_brand b JOIN bot_sections s ON s.user_id = b.user_id`);
  if (hasTable("validated_facts")) q.run(`INSERT INTO project_facts (id, user_id, section_id, text, category, source, status, proposed_by_bot, proposed_by_name, created_at, validated_at, validated_by, retracted_at, updated_at)
    SELECT 'fact_' || lower(hex(randomblob(10))), f.user_id, s.id, f.text, f.category, f.source, f.status, f.proposed_by_bot, f.proposed_by_name, f.created_at, f.validated_at, f.validated_by, f.retracted_at, f.updated_at
    FROM validated_facts f JOIN bot_sections s ON s.user_id = f.user_id WHERE f.status = 'validated'`);
  if (hasTable("design_journal")) q.run(`INSERT INTO project_design_journal (id, user_id, section_id, topic, decision, why, by_kind, bot_id, created_at)
    SELECT 'dj_' || lower(hex(randomblob(10))), j.user_id, s.id, j.topic, j.decision, j.why, j.by_kind, j.bot_id, j.created_at FROM design_journal j JOIN bot_sections s ON s.user_id = j.user_id`);
});

// Only constant SQL fragments. Section and user IDs are always bound parameters.
const tables = { user_brand: "project_brand", validated_facts: "project_facts", design_journal: "project_design_journal" } as const;
export type BrandSection = string | null;
export function brandTable(name: keyof typeof tables, userId: string, sectionId: BrandSection) {
  if (sectionId == null) return { table: name, where: "user_id = ?", columns: "user_id", marks: "?", args: [userId] };
  if (!sections.owned(userId, sectionId)) fail(404, "That section does not exist.");
  return { table: tables[name], where: "user_id = ? AND section_id = ?", columns: "user_id, section_id", marks: "?, ?", args: [userId, sectionId] };
}

/** What goes for good with a project (the tables above cascade, its instructions are its own column): said before it is deleted. */
export function projectContents(userId: string, sectionId: string) {
  const section = sections.owned(userId, sectionId) ?? fail(404, "That section does not exist.");
  const has = (sql: string) => !!q.get(`SELECT 1 FROM ${sql} user_id = ? AND section_id = ? LIMIT 1`, userId, sectionId);
  return {
    brand: has("project_brand WHERE"), facts: has("project_facts WHERE retracted_at IS NULL AND"),
    journal: has("project_design_journal WHERE"), instructions: !!section.instructions,
  };
}

/** A temporary helper has no sidebar entry. Resolve its own parent's project without changing its permissions. */
export function brandSection(bot: Pick<BotRecord, "id" | "userId" | "sectionId" | "parentId">): BrandSection {
  // A turn may still hold the old bot record while its owner moves it. Do not mix brands in that turn.
  const current = q.get<{ section_id: string | null }>("SELECT section_id FROM bots WHERE id = ? AND user_id = ?", bot.id, bot.userId);
  if (!current || current.section_id !== bot.sectionId) return fail(409, "Project changed. Start again in the current project.");
  const seen = new Set<string>();
  while (!bot.sectionId && bot.parentId) {
    const parent = bots.owned(bot.userId, bot.parentId);
    if (!parent || seen.has(parent.id)) return fail(404, "That section does not exist.");
    seen.add(parent.id);
    bot = parent;
  }
  return bot.sectionId ?? null;
}

/** Only an authenticated owner request may name a section. Tool input never selects one. */
export function requestedSection(c: Context<{ Variables: { user: UserRecord } }>, body?: Record<string, unknown>): BrandSection {
  const query = c.req.queries("sectionId");
  const sectionId = query?.[0] ?? body?.sectionId;
  if ((query && query.length !== 1) || (body?.sectionId !== undefined && sectionId !== body.sectionId))
    return fail(400, "Conflicting projects.");
  if (sectionId === undefined || sectionId === null) return null;
  if (typeof sectionId !== "string" || !sections.owned(c.get("user").id, sectionId))
    return fail(404, "That section does not exist.");
  return sectionId;
}
