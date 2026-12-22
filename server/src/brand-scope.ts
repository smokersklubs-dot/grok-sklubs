import type { Context } from "hono";
import { db, q } from "./db.js";
import { fail } from "./routeinput.js";
import { bots, sections, type BotRecord, type UserRecord } from "./store.js";

/**
 * Settings → Pages. Unassigned bots retain the account's existing rows. A project starts
 * empty and never falls back to another space, even before its owner sets up its kit.
 * Separate additive partitions also keep older servers from mistaking project data for
 * account-wide instructions on rollback. No private records are copied during upgrade:
 * the owner is asked which projects take the account's brand over (brand-copy.ts).
 */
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
