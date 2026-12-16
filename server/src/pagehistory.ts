import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { VersionFile } from "./missiontypes.js";

/**
 * Historical references belong to the owner, never to the public serving layer.
 * Keep one copy of each snapshot in page_versions. A render past the normal
 * history window survives only as a bounded creation pin, not a workshop slot.
 */
export const PAGE_RENDER_LIMIT = 40;

export function setupPageHistory(db: DatabaseSync) {
  // Match a mission's historical page references without putting the new token in a shared work link.
  db.function("workshop_digest", { deterministic: true }, value => typeof value === "string" ? digest(value) : null);
  db.exec(`
    CREATE TABLE IF NOT EXISTS creation_page_pins (
      version_id INTEGER PRIMARY KEY REFERENCES page_versions(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS page_workshop_links (
      old_digest TEXT PRIMARY KEY,
      current_token TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS page_workshop_current ON page_workshop_links(current_token);
  `);
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Called inside the same transaction as link revocation. No redirects on /p/ or access for old guest URLs. */
export function rotateWorkshopLink(db: DatabaseSync, owner: string, previous: string, next: string): boolean {
  const update = db.prepare("UPDATE pages SET token = ? WHERE token = ? AND user_id = ?").run(next, previous, owner);
  if (!update.changes) return false;
  db.prepare("INSERT INTO page_workshop_links(old_digest,current_token) VALUES(?,?)").run(digest(previous), next);
  return true;
}

/** Only an authenticated read of the owner's workshop may resolve an old chat link. */
export function workshopToken(db: DatabaseSync, owner: string, previous: string): string | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(previous)) return null;
  const row = db.prepare(`SELECT p.token FROM page_workshop_links l JOIN pages p ON p.token=l.current_token
    WHERE l.old_digest=? AND p.user_id=?`).get(digest(previous), owner);
  return typeof row?.token === "string" ? row.token : null;
}

/** A globally unique page version, owning bot and immutable path must all agree.
 * This also repairs render references from rotations predating page_workshop_links.
 * Never modify creation_versions or hand another viewer a fresh bearer link. */
export function pinnedPageToken(db: DatabaseSync, viewer: string, botId: string, path: string, id: number): string | null {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const row = db.prepare(`SELECT p.token FROM page_versions v JOIN pages p ON p.bot_id=v.bot_id AND p.path=v.path
    WHERE v.id=? AND v.bot_id=? AND v.path=? AND p.user_id=? AND p.created_at<=v.created_at`)
    .get(id, botId, path, viewer);
  return typeof row?.token === "string" ? row.token : null;
}

export function resolveCreationPage(db: DatabaseSync, viewer: string | undefined, botId: string, file: VersionFile): VersionFile {
  if (file.kind !== "page") return file;
  const { pageToken, ...fields } = file;
  const current = viewer && pageToken && file.pageVersion != null ? pinnedPageToken(db, viewer, botId, file.path, file.pageVersion) : null;
  return current ? { ...fields, pageToken: current } : { ...fields, available: false };
}

const hasTable = (db: DatabaseSync, name: string) =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

/** During boot, creation_renders may not exist yet. Immutable versions can
 * also point to a page directly, without a corresponding trajectory entry. */
function referencedIds(db: DatabaseSync, botId: string, path: string, min: number, max: number): number[] {
  const queries: string[] = [];
  if (hasTable(db, "creation_renders")) queries.push(`
    SELECT r.page_version AS id FROM creation_renders r JOIN creations c ON c.id=r.creation_id
    WHERE c.bot_id=$bot AND r.kind='page' AND r.path=$path AND r.page_token IS NOT NULL
      AND r.page_version BETWEEN $min AND $max`);
  if (hasTable(db, "creation_versions")) queries.push(`
    SELECT json_extract(f.value,'$.pageVersion') AS id FROM creations c
      JOIN creation_versions cv ON cv.creation_id=c.id
      JOIN json_each(CASE WHEN json_valid(cv.files) THEN cv.files ELSE '[]' END) AS f
    WHERE c.bot_id=$bot AND f.type='object' AND json_extract(f.value,'$.kind')='page'
      AND json_extract(f.value,'$.path')=$path AND json_type(f.value,'$.pageToken')='text'
      AND json_extract(f.value,'$.pageVersion') BETWEEN $min AND $max`);
  if (!queries.length) return [];
  return db.prepare(`SELECT v.id FROM page_versions v JOIN (${queries.join(" UNION ")}) refs ON refs.id=v.id
    WHERE v.bot_id=$bot AND v.path=$path ORDER BY v.id DESC LIMIT ${PAGE_RENDER_LIMIT}`)
    .all({ $bot: botId, $path: path, $min: min, $max: max }).map((row) => Number(row.id));
}

export function pageVersionPinned(db: DatabaseSync, botId: string, path: string, id: number): boolean {
  return referencedIds(db, botId, path, id, id).length !== 0;
}

/** Discard only unreferenced overflow. Bound retained render bytes even if a
 * user repeatedly pins the same page in different creation projects. */
export function prunePageHistory(db: DatabaseSync, botId: string, path: string, keep: number) {
  const boundary = db.prepare("SELECT id FROM page_versions WHERE bot_id=? AND path=? ORDER BY id DESC LIMIT 1 OFFSET ?")
    .get(botId, path, keep);
  if (!boundary) return;
  const last = Number(boundary.id);
  const pins = referencedIds(db, botId, path, 1, last);
  db.prepare(`DELETE FROM page_versions WHERE bot_id=? AND path=? AND id<=?
    AND id NOT IN (SELECT value FROM json_each(?))`).run(botId, path, last, JSON.stringify(pins));
  db.prepare(`INSERT OR IGNORE INTO creation_page_pins(version_id)
    SELECT id FROM page_versions WHERE bot_id=? AND path=? AND id<=?`).run(botId, path, last);
}
