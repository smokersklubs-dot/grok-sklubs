import { createHash } from "node:crypto";
import { db, q } from "./db.js";
import { bots, newId, now, type BotRecord } from "./store.js";
import { identityDocs } from "./botcare.js";
import { botStyle, setBotStyle } from "./botstyle.js";
import { fail } from "./routeinput.js";

import type { IdentitySnapshot, IdentityTimeline } from "./clientshared/evolution.js";

export const IDENTITY_HISTORY_LIMIT = 24;

// Capture the prior state in the same SQLite statement as the edit. The normal settings
// PATCH, an approved proposal, SOUL.md, style and personality editors all use these stores.
// Hooks are connection-local: rolling back the server leaves no trigger on an older writer.
db.exec(`
  CREATE TABLE IF NOT EXISTS bot_identity_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at INTEGER NOT NULL, snapshot TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bot_identity_versions_by_owner ON bot_identity_versions(bot_id,user_id,id DESC);
  CREATE TEMP TABLE IF NOT EXISTS identity_restoring (bot_id TEXT PRIMARY KEY);
  CREATE TEMP VIEW IF NOT EXISTS identity_before AS
    SELECT b.id AS bot_id, b.user_id, json_object(
      'name', b.name, 'label', b.label, 'description', b.description, 'instructions', b.instructions,
      'style', COALESCE((SELECT style FROM bot_style WHERE bot_id = b.id), 'normal'),
      'documents', json((SELECT json_group_array(json_object('title', title, 'body', body, 'personality', personality))
        FROM (SELECT * FROM bot_identity_docs WHERE bot_id = b.id ORDER BY position, updated_at)))
    ) AS snapshot FROM bots b WHERE b.kind = 'agent';
`);

// No writes for routine updates (unread counts, model switches, visual appearance, etc.).
// UPSERT on bot_style visits both INSERT and UPDATE, so only capture genuinely new inserts.
const hooks = [
  ["fields", "UPDATE OF name,label,description,instructions ON main.bots", "OLD.id",
    "OLD.name != NEW.name OR OLD.label != NEW.label OR OLD.description != NEW.description OR OLD.instructions != NEW.instructions"],
  ["doc_add", "INSERT ON main.bot_identity_docs", "NEW.bot_id", "1"],
  ["doc_edit", "UPDATE OF title,body,personality ON main.bot_identity_docs", "OLD.bot_id",
    "OLD.title != NEW.title OR OLD.body != NEW.body OR OLD.personality != NEW.personality"],
  ["doc_delete", "DELETE ON main.bot_identity_docs", "OLD.bot_id", "1"],
  ["style_add", "INSERT ON main.bot_style", "NEW.bot_id",
    "NEW.style != 'normal' AND NOT EXISTS (SELECT 1 FROM bot_style WHERE bot_id = NEW.bot_id)"],
  ["style_edit", "UPDATE OF style ON main.bot_style", "OLD.bot_id", "OLD.style != NEW.style"],
] as const;
for (const [name, event, bot, changed] of hooks) {
  db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS identity_${name} BEFORE ${event}
    WHEN (${changed}) AND NOT EXISTS (SELECT 1 FROM identity_restoring WHERE bot_id = ${bot})
    BEGIN
      INSERT INTO bot_identity_versions(bot_id,user_id,at,snapshot)
        SELECT bot_id,user_id,CAST(unixepoch('subsec') * 1000 AS INTEGER),snapshot FROM identity_before WHERE bot_id = ${bot};
    END;`);
}
db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS identity_prune AFTER INSERT ON main.bot_identity_versions
  BEGIN
    DELETE FROM bot_identity_versions WHERE bot_id = NEW.bot_id AND user_id = NEW.user_id
      AND id <= (SELECT id FROM bot_identity_versions WHERE bot_id = NEW.bot_id AND user_id = NEW.user_id
        ORDER BY id DESC LIMIT 1 OFFSET ${IDENTITY_HISTORY_LIMIT});
  END;`);

function snapshot(bot: BotRecord): IdentitySnapshot {
  return {
    name: bot.name, label: bot.label, description: bot.description, instructions: bot.instructions,
    style: botStyle(bot.id),
    documents: identityDocs.list(bot.id).map(({ title, body, personality }) => ({ title, body, personality })),
  };
}

function latestVersion(bot: BotRecord) {
  return q.get<{ id: number }>("SELECT id FROM bot_identity_versions WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1", bot.id, bot.userId)?.id ?? 0;
}

// A conversation reset can reuse a proposal sequence number. Include the generation and
// version counter so even an edit followed by undo invalidates the previously opened form.
export function identityRevision(bot: BotRecord, current = snapshot(bot)): string {
  return createHash("sha256").update(JSON.stringify([bot.id, bot.generation, latestVersion(bot), current])).digest("hex");
}

// The chat action references the private snapshot; it never duplicates the owner's
// documents or instructions in the transcript or in the self_update revision store.
export function undoIdentity(bot: BotRecord, reference: string) {
  const revision = reference.slice("identity:".length);
  if (revision !== identityRevision(bot)) return fail(409, "The identity changed. Reload before restoring.");
  const restored = restoreIdentity(bot.userId, bot.id, latestVersion(bot), revision);
  bots.announce(restored);
}

export function identityHistory(bot: BotRecord): IdentityTimeline {
  const current = snapshot(bot);
  const versions = q.all<{ id: number; at: number; snapshot: string }>(
    "SELECT id,at,snapshot FROM bot_identity_versions WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?",
    bot.id, bot.userId, IDENTITY_HISTORY_LIMIT,
  ).map(({ id, at, snapshot }) => ({ id, at, ...JSON.parse(snapshot) as IdentitySnapshot }));
  return { revision: identityRevision(bot, current), current, versions };
}

export function restoreIdentity(owner: string, botId: string, id: number, revision: string) {
  return q.tx(() => {
    const bot = bots.owned(owner, botId) ?? fail(404, "That bot does not exist.");
    if (bot.kind !== "agent") return fail(404, "That bot does not exist.");
    const version = q.get<{ snapshot: string }>(
      "SELECT snapshot FROM bot_identity_versions WHERE id = ? AND bot_id = ? AND user_id = ?", id, bot.id, owner,
    ) ?? fail(404, "That version does not exist.");
    const current = snapshot(bot);
    if (revision !== identityRevision(bot, current)) return fail(409, "The identity changed. Reload before restoring.");
    const saved = JSON.parse(version.snapshot) as IdentitySnapshot;
    if (JSON.stringify(saved) === JSON.stringify(current)) return bot;

    // Keep exactly one undo point. Intermediate document deletions and insertions are
    // transaction-local and cannot appear as incomplete versions after a failed restore.
    q.run("INSERT INTO bot_identity_versions(bot_id,user_id,at,snapshot) VALUES(?,?,?,?)", bot.id, owner, now(), JSON.stringify(current));
    q.run("INSERT INTO identity_restoring(bot_id) VALUES(?)", bot.id);
    bots.patch(bot.id, { name: saved.name, label: saved.label, description: saved.description, instructions: saved.instructions });
    if (saved.style !== current.style) setBotStyle(bot.id, saved.style);
    if (JSON.stringify(saved.documents) !== JSON.stringify(current.documents)) {
      q.run("DELETE FROM bot_identity_docs WHERE bot_id = ?", bot.id);
      for (const [position, doc] of saved.documents.entries()) {
        q.run("INSERT INTO bot_identity_docs(id,bot_id,title,body,personality,position,updated_at) VALUES (?,?,?,?,?,?,?)",
          newId("idoc"), bot.id, doc.title, doc.body, doc.personality, position, now());
      }
    }
    q.run("DELETE FROM identity_restoring WHERE bot_id = ?", bot.id);
    const updated = bots.byId(bot.id)!;
    if (JSON.stringify(snapshot(updated)) !== JSON.stringify(saved)) return fail(409, "The version could not be restored completely.");
    return updated;
  });
}
