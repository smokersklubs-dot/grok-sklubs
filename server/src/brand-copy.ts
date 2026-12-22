import { db, q } from "./db.js";
import { newId, now, sections } from "./store.js";
import { MAX_FACTS, MAX_PENDING } from "./facts.js";
import { DESIGN_MAX } from "./designjournal.js";

/**
 * A project never reads the account's brand by itself (brand-scope.ts: two brands must not mix). The kit, facts and design
 * journal an account wrote before its bots were in projects are therefore OFFERED to those projects: the owner is asked
 * once (User.brandCopy, web BrandCopy.tsx) and can do it any time in Settings → Shared pages. A copy is made only into a project
 * the owner names and that has neither a kit nor a validated fact; it is independent of the account's own from then on.
 */
db.exec("CREATE TABLE IF NOT EXISTS brand_copy_answers (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL)");

export interface BrandCopyOffer { kit: boolean; facts: number; journal: number; sections: { id: string; name: string }[] }

const number = (sql: string, ...args: string[]) => q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`, ...args)!.n;
/** A retracted fact is not true any more: it is not offered. */
const LIVE = "status IN ('validated', 'proposed')";
const EMPTY = `NOT EXISTS (SELECT 1 FROM project_brand p WHERE p.user_id = s.user_id AND p.section_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM project_facts f WHERE f.user_id = s.user_id AND f.section_id = s.id AND f.status = 'validated')`;

/** What the account has, and its projects with bots that have no brand of their own yet. */
export function brandCopyOffer(userId: string): BrandCopyOffer {
  const kit = !!q.get("SELECT 1 FROM user_brand WHERE user_id = ?", userId);
  const facts = number(`validated_facts WHERE user_id = ? AND ${LIVE}`, userId);
  const journal = number("design_journal WHERE user_id = ?", userId);
  return { kit, facts, journal, sections: !kit && !facts && !journal ? [] : q.all<{ id: string; name: string }>(`SELECT s.id, s.name FROM bot_sections s
    WHERE s.user_id = ? AND ${EMPTY} AND EXISTS (SELECT 1 FROM bots b WHERE b.section_id = s.id AND b.user_id = s.user_id) ORDER BY s.position, s.created_at`, userId) };
}

/** Whether to ask: something to take over, a project without a brand, and no answer yet. */
export const askBrandCopy = (userId: string) => !q.get("SELECT 1 FROM brand_copy_answers WHERE user_id = ?", userId) && brandCopyOffer(userId).sections.length > 0;

/**
 * Copies the account's brand into these projects, all or none of them; no project is a "no thanks". Either is the answer to
 * the question. `full`: facts or decisions were left out because they would pass the account's limits.
 */
export function copyBrand(userId: string, ids: string[]): { copied: number; full: boolean } | "unknown" | "filled" {
  if (ids.some((id) => !sections.owned(userId, id))) return "unknown";
  return q.tx(() => {
    if (ids.some((id) => !q.get(`SELECT 1 FROM bot_sections s WHERE s.id = ? AND s.user_id = ? AND ${EMPTY}`, id, userId))) return "filled" as const;
    const at = now();
    let full = false;
    for (const id of ids) {
      q.run("INSERT INTO project_brand (user_id, section_id, data, updated_at) SELECT user_id, ?, data, ? FROM user_brand WHERE user_id = ?", id, at, userId);
      // A bot of the project may already have proposed the same fact, or noted the same decision: those stay as they are.
      const facts = q.all<{ id: string; status: string }>(`SELECT id, status FROM validated_facts v WHERE user_id = ? AND ${LIVE} AND NOT EXISTS (SELECT 1 FROM project_facts p WHERE p.user_id = v.user_id AND p.section_id = ? AND p.text = v.text) ORDER BY created_at`, userId, id);
      const proposed = facts.filter((f) => f.status === "proposed").length;
      const kept = room(userId, "facts") < facts.length ? [] : room(userId, "pending") < proposed ? facts.filter((f) => f.status === "validated") : facts;
      for (const f of kept) q.run(`INSERT INTO project_facts (id, user_id, section_id, text, category, source, status, proposed_by_bot, proposed_by_name, created_at, validated_at, validated_by, updated_at)
        SELECT ?, user_id, ?, text, category, source, status, proposed_by_bot, proposed_by_name, created_at, validated_at, validated_by, ? FROM validated_facts WHERE id = ?`, newId("fact"), id, at, f.id);
      const journal = q.all<{ id: string }>("SELECT id FROM design_journal d WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM project_design_journal p WHERE p.user_id = d.user_id AND p.section_id = ? AND p.topic = d.topic AND p.decision = d.decision) ORDER BY created_at", userId, id);
      const fits = room(userId, "journal") >= journal.length;
      if (fits) for (const d of journal) q.run("INSERT INTO project_design_journal (id, user_id, section_id, topic, decision, why, by_kind, bot_id, created_at) SELECT ?, user_id, ?, topic, decision, why, by_kind, bot_id, created_at FROM design_journal WHERE id = ?", newId("dj"), id, d.id);
      full ||= !fits || kept.length < facts.length;
    }
    q.run("INSERT INTO brand_copy_answers (user_id, at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET at = excluded.at", userId, at);
    return { copied: ids.length, full };
  });
}

/** What may still be added before the limits every partition shares (facts.ts, designjournal.ts). */
function room(userId: string, what: "facts" | "pending" | "journal"): number {
  if (what === "journal") return DESIGN_MAX - number("design_journal WHERE user_id = ?", userId) - number("project_design_journal WHERE user_id = ?", userId);
  const filter = what === "pending" ? " AND status = 'proposed'" : "";
  return (what === "pending" ? MAX_PENDING : MAX_FACTS) - number(`validated_facts WHERE user_id = ?${filter}`, userId) - number(`project_facts WHERE user_id = ?${filter}`, userId);
}
