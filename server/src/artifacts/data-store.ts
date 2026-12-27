import type { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

export type GuestRole = "viewer" | "commenter" | "contributor" | "editor";
export type ArtifactRole = GuestRole | "owner";
export type Scope = "personal" | "shared";
export const DATA_BYTES = 64 * 1024;
export const SOURCE_BYTES = 512 * 1024;
export const guestRole = (r: unknown): r is GuestRole =>
  r === "viewer" || r === "commenter" || r === "contributor" || r === "editor";
export const canContribute = (role: ArtifactRole) => role === "contributor" || role === "editor" || role === "owner";

/**
 * Additive page extension, like page_links. Uses the native foreign keys and transactions.
 * A rotation moves all references, deletion (including delete + recreate at the same path)
 * removes them. No runtime values enter the HTML, version history, model or export.
 */
export function installArtifactData(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS artifact_grants (
      page TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE,
      owner TEXT NOT NULL, member TEXT NOT NULL, workspace TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('viewer','commenter','contributor','editor')),
      nonce TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
      PRIMARY KEY(page, member), CHECK(owner != member),
      FOREIGN KEY(workspace, owner) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE,
      FOREIGN KEY(workspace, member) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS artifact_grants_inbox ON artifact_grants(member,created_at);
    CREATE TABLE IF NOT EXISTS artifact_values (
      page TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE,
      principal TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK(scope IN ('personal','shared')),
      revision INTEGER NOT NULL CHECK(revision>0), payload TEXT NOT NULL CHECK(length(CAST(payload AS BLOB)) <= 65536),
      PRIMARY KEY(page,principal,scope)
    );
    CREATE INDEX IF NOT EXISTS artifact_values_account ON artifact_values(principal);
    CREATE TABLE IF NOT EXISTS artifact_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE,
      author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS artifact_comments_page ON artifact_comments(page,id);
    CREATE TABLE IF NOT EXISTS artifact_proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT, page TEXT NOT NULL, author TEXT NOT NULL,
      version INTEGER NOT NULL, text TEXT NOT NULL CHECK(length(CAST(text AS BLOB)) <= 524288),
      UNIQUE(page,author),
      FOREIGN KEY(page,author) REFERENCES artifact_grants(page,member) ON UPDATE CASCADE ON DELETE CASCADE
    );
    CREATE TRIGGER IF NOT EXISTS artifact_departed AFTER DELETE ON artifact_grants
    BEGIN
      DELETE FROM artifact_values WHERE page=OLD.page AND principal=OLD.member AND scope='personal';
      DELETE FROM artifact_comments WHERE page=OLD.page AND author=OLD.member;
    END;
    -- ART-10: structured records, one row per entry of a named collection (clients, quotes, invoices…), for apps
    -- that outgrow one 64 KiB value. Same scopes and owners as artifact_values; same cascades.
    CREATE TABLE IF NOT EXISTS artifact_records (
      page TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE,
      principal TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK(scope IN ('personal','shared')),
      collection TEXT NOT NULL CHECK(length(collection) BETWEEN 1 AND 64),
      id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 64),
      revision INTEGER NOT NULL CHECK(revision>0),
      payload TEXT NOT NULL CHECK(length(CAST(payload AS BLOB)) <= 65536),
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY(page,principal,scope,collection,id)
    );
    CREATE INDEX IF NOT EXISTS artifact_records_account ON artifact_records(principal);
    CREATE INDEX IF NOT EXISTS artifact_records_recent ON artifact_records(page,principal,scope,collection,updated_at);
    -- One monotonic revision floor per app/scope/principal. No record IDs or values
    -- are retained: a stale edit cannot match a new record after delete + create.
    CREATE TABLE IF NOT EXISTS artifact_record_epochs (
      page TEXT NOT NULL REFERENCES pages(token) ON UPDATE CASCADE ON DELETE CASCADE,
      principal TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK(scope IN ('personal','shared')),
      next_revision INTEGER NOT NULL CHECK(next_revision BETWEEN 1 AND 9007199254740991),
      PRIMARY KEY(page,principal,scope)
    );
    CREATE TRIGGER IF NOT EXISTS artifact_record_epoch_after_delete AFTER DELETE ON artifact_records
    WHEN EXISTS (SELECT 1 FROM pages WHERE token=OLD.page)
      AND EXISTS (SELECT 1 FROM users WHERE id=OLD.principal)
    BEGIN
      INSERT INTO artifact_record_epochs(page,principal,scope,next_revision)
      VALUES(OLD.page,OLD.principal,OLD.scope,OLD.revision+1)
      ON CONFLICT(page,principal,scope) DO UPDATE SET next_revision=MAX(next_revision,excluded.next_revision);
    END;
    CREATE TRIGGER IF NOT EXISTS artifact_departed_records AFTER DELETE ON artifact_grants
    BEGIN
      DELETE FROM artifact_records WHERE page=OLD.page AND principal=OLD.member AND scope='personal';
    END;
    CREATE TRIGGER IF NOT EXISTS artifact_role_changed AFTER UPDATE OF role ON artifact_grants
    BEGIN
      DELETE FROM artifact_proposals WHERE page=OLD.page AND author=OLD.member;
    END;
    CREATE TRIGGER IF NOT EXISTS artifact_workspace_downgrade AFTER UPDATE OF role ON workspace_members
      WHEN NEW.role='viewer' AND OLD.role!='viewer'
    BEGIN
      DELETE FROM artifact_grants WHERE workspace=NEW.workspace_id
        AND (owner=NEW.user_id OR (member=NEW.user_id AND role!='viewer'));
    END;
  `);
}

/** Called inside the same transaction as the owner's grant. Pick an actual common workspace
 * where the owner may share and the requested role is compatible with the member's role. */
export function grant(db: DatabaseSync, token: string, owner: string, member: string, role: GuestRole | null) {
  if (role === null) {
    return !!db.prepare("DELETE FROM artifact_grants WHERE page=? AND owner=? AND member=?").run(token, owner, member).changes;
  }
  const row = db.prepare(`SELECT a.workspace_id AS workspace FROM workspace_members a
    JOIN workspace_members b ON a.workspace_id=b.workspace_id
    JOIN pages p ON p.token=? AND p.user_id=a.user_id AND p.path LIKE 'artifacts/%'
    WHERE a.user_id=? AND b.user_id=? AND a.user_id<>b.user_id AND a.role IN ('owner','admin','member')
      AND (b.role IN ('owner','admin','member') OR (b.role='viewer' AND ?='viewer'))
    ORDER BY a.workspace_id LIMIT 1`).get(token, owner, member, role);
  if (!row || typeof row.workspace !== "string") return false;
  const count = db.prepare("SELECT count(*) AS n FROM artifact_grants WHERE page=? AND member<>?").get(token, member);
  if (Number(count?.n) >= 50) return false;
  db.prepare(`INSERT INTO artifact_grants(page,owner,member,workspace,role,nonce,created_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(page,member) DO UPDATE SET workspace=excluded.workspace,role=excluded.role,nonce=excluded.nonce`)
    .run(token, owner, member, row.workspace, role, randomBytes(18).toString("base64url"), Date.now());
  return true;
}

export function readValue(db: DatabaseSync, page: string, principal: string, scope: Scope) {
  const r = db.prepare("SELECT payload,revision FROM artifact_values WHERE page=? AND principal=? AND scope=?")
    .get(page, principal, scope);
  return r ? { revision: Number(r.revision), value: JSON.parse(String(r.payload)) as unknown } : { revision: 0, value: null };
}

/** A clear keeps a tombstone revision. Old tabs cannot recreate deleted data via revision 0. */
export function writeValue(db: DatabaseSync, page: string, principal: string, scope: Scope, revision: number, payload: string) {
  const bytes = Buffer.byteLength(payload);
  if (bytes > DATA_BYTES) return "quota";
  const used = db.prepare(`SELECT COALESCE(SUM(length(CAST(payload AS BLOB))),0) AS n FROM artifact_values
    WHERE principal=? AND NOT (page=? AND scope=?)`).get(principal, page, scope);
  if (payload !== "null" && Number(used?.n) + bytes > 8 * 1024 * 1024) return "quota";
  const result = revision === 0
    ? db.prepare("INSERT INTO artifact_values(page,principal,scope,revision,payload) VALUES(?,?,?,1,?) ON CONFLICT DO NOTHING")
      .run(page, principal, scope, payload)
    : db.prepare("UPDATE artifact_values SET payload=?,revision=revision+1 WHERE page=? AND principal=? AND scope=? AND revision=?")
      .run(payload, page, principal, scope, revision);
  return result.changes ? "ok" : "conflict";
}

// ───────────── ART-10: structured records ─────────────
/** Per account, all apps together (records only; the single values keep their own 8 MiB). */
export const RECORDS_BYTES = 64 * 1024 * 1024;
/** Per app, scope and person: enough for a CRM or a quote book, bounded for one SQLite file. */
export const RECORDS_PER_APP = 50_000;
// Upper half of safe integers is reserved for provisional client-side offline revisions.
const RECORD_REVISION_LIMIT = 2 ** 52;
export const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
export const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

export type RecordRow = { id: string; revision: number; value: unknown; createdAt: number; updatedAt: number };
type Key = { page: string; principal: string; scope: Scope; collection: string };
const row = (r: Record<string, unknown>): RecordRow => ({
  id: String(r.id), revision: Number(r.revision), value: JSON.parse(String(r.payload)),
  createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
});

/** Search (text anywhere in the entry), equality filters on top-level fields, sort, page. */
export function listRecords(db: DatabaseSync, k: Key, o: { q?: string; where?: Record<string, string | number | boolean>; order?: "updated" | "created"; desc?: boolean; limit?: number; offset?: number } = {}) {
  const parts = ["page=?", "principal=?", "scope=?", "collection=?"];
  const args: (string | number)[] = [k.page, k.principal, k.scope, k.collection];
  if (o.q && o.q.trim()) { parts.push("instr(lower(payload), lower(?)) > 0"); args.push(o.q.trim().slice(0, 200)); }
  for (const [field, v] of Object.entries(o.where ?? {}).slice(0, 8)) {
    if (!FIELD.test(field)) continue;
    parts.push(`json_extract(payload, '$.${field}') = ?`);
    args.push(typeof v === "boolean" ? (v ? 1 : 0) : v);
  }
  const where = parts.join(" AND ");
  const limit = Math.max(1, Math.min(500, Math.trunc(o.limit ?? 100) || 100));
  const offset = Math.max(0, Math.trunc(o.offset ?? 0) || 0);
  const order = `${o.order === "created" ? "created_at" : "updated_at"} ${o.desc === false ? "ASC" : "DESC"}, id ASC`;
  const total = Number(db.prepare(`SELECT count(*) AS n FROM artifact_records WHERE ${where}`).get(...args)?.n ?? 0);
  const records = db.prepare(`SELECT id,revision,payload,created_at,updated_at FROM artifact_records WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...args, limit, offset).map(r => row(r as Record<string, unknown>));
  return { records, total, hasMore: offset + records.length < total };
}

export function getRecord(db: DatabaseSync, k: Key, id: string): RecordRow | null {
  const r = db.prepare("SELECT id,revision,payload,created_at,updated_at FROM artifact_records WHERE page=? AND principal=? AND scope=? AND collection=? AND id=?")
    .get(k.page, k.principal, k.scope, k.collection, id);
  return r ? row(r as Record<string, unknown>) : null;
}

/** The collections of an app and their sizes. */
export function collections(db: DatabaseSync, page: string, principal: string, scope: Scope) {
  return db.prepare("SELECT collection AS name, count(*) AS count FROM artifact_records WHERE page=? AND principal=? AND scope=? GROUP BY collection ORDER BY collection")
    .all(page, principal, scope).map(r => ({ name: String(r.name), count: Number(r.count) }));
}

/** Creates (revision 0) or replaces one entry, only at the revision the caller read. Call inside a transaction. */
export function putRecord(db: DatabaseSync, k: Key, id: string, revision: number, payload: string, now = Date.now()):
  { status: "ok"; revision: number } | { status: "conflict" | "quota" | "missing" } {
  const bytes = Buffer.byteLength(payload);
  if (bytes > DATA_BYTES) return { status: "quota" };
  const old = db.prepare("SELECT revision, length(CAST(payload AS BLOB)) AS b FROM artifact_records WHERE page=? AND principal=? AND scope=? AND collection=? AND id=?")
    .get(k.page, k.principal, k.scope, k.collection, id);
  if (revision === 0 ? !!old : !old) return { status: old ? "conflict" : "missing" };
  if (old && Number(old.revision) !== revision) return { status: "conflict" };
  if (old && revision >= RECORD_REVISION_LIMIT - 1) return { status: "quota" };
  const used = Number(db.prepare("SELECT COALESCE(SUM(length(CAST(payload AS BLOB))),0) AS n FROM artifact_records WHERE principal=?").get(k.principal)?.n ?? 0);
  if (used - Number(old?.b ?? 0) + bytes > RECORDS_BYTES) return { status: "quota" };
  if (!old) {
    const count = Number(db.prepare("SELECT count(*) AS n FROM artifact_records WHERE page=? AND principal=? AND scope=?").get(k.page, k.principal, k.scope)?.n ?? 0);
    if (count >= RECORDS_PER_APP) return { status: "quota" };
    const next = Number(db.prepare("SELECT next_revision FROM artifact_record_epochs WHERE page=? AND principal=? AND scope=?")
      .get(k.page, k.principal, k.scope)?.next_revision ?? 1);
    if (!Number.isSafeInteger(next) || next >= RECORD_REVISION_LIMIT) return { status: "quota" };
    db.prepare("INSERT INTO artifact_records(page,principal,scope,collection,id,revision,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(k.page, k.principal, k.scope, k.collection, id, next, payload, now, now);
    return { status: "ok", revision: next };
  }
  db.prepare("UPDATE artifact_records SET payload=?,revision=revision+1,updated_at=? WHERE page=? AND principal=? AND scope=? AND collection=? AND id=? AND revision=?")
    .run(payload, now, k.page, k.principal, k.scope, k.collection, id, revision);
  return { status: "ok", revision: revision + 1 };
}

/** Deletes one entry, only at the revision the caller read. */
export function deleteRecord(db: DatabaseSync, k: Key, id: string, revision: number): "ok" | "conflict" | "missing" {
  const r = db.prepare("DELETE FROM artifact_records WHERE page=? AND principal=? AND scope=? AND collection=? AND id=? AND revision=?")
    .run(k.page, k.principal, k.scope, k.collection, id, revision);
  if (r.changes) return "ok";
  return getRecord(db, k, id) ? "conflict" : "missing";
}

/** Every entry of an app's scope, for a JSON backup (export) — the person's own data only. */
export function exportRecords(db: DatabaseSync, page: string, principal: string, scope: Scope) {
  const out: Record<string, { id: string; revision: number; value: unknown; createdAt: number; updatedAt: number }[]> = Object.create(null);
  for (const r of db.prepare("SELECT collection,id,revision,payload,created_at,updated_at FROM artifact_records WHERE page=? AND principal=? AND scope=? ORDER BY collection,created_at,id").iterate(page, principal, scope)) {
    const x = r as Record<string, unknown>;
    (out[String(x.collection)] ??= []).push(row(x));
  }
  return out;
}

/**
 * ART-11: after an update of an app's code, the collections that hold saved entries (anyone's, any scope) but that the
 * new code no longer names as a string ('quotes', "quotes" or `quotes`). Saved data outlives the code, so such a
 * collection is most likely renamed or dropped by mistake: the app would look empty although nothing is lost.
 */
export function orphanedCollections(db: DatabaseSync, page: string, texts: string[]): { name: string; count: number }[] {
  let rows: { name: string; count: number }[];
  try {
    rows = db.prepare("SELECT collection AS name, count(*) AS count FROM artifact_records WHERE page=? GROUP BY collection ORDER BY collection")
      .all(page).map(r => ({ name: String(r.name), count: Number(r.count) }));
  } catch { return []; } // no records table yet: nothing saved, nothing to check
  const named = (name: string) => texts.some(t => t.includes(`'${name}'`) || t.includes(`"${name}"`) || t.includes("`" + name + "`"));
  return rows.filter(r => !named(r.name));
}

/** The sentence added to an update's result when orphanedCollections finds some (empty otherwise). */
export function savedDataNote(db: DatabaseSync, page: string, texts: string[]): string {
  const orphans = orphanedCollections(db, page, texts);
  if (!orphans.length) return "";
  const one = orphans.length === 1;
  return ` Saved data check: ${orphans.map((o) => `"${o.name}" (${o.count} saved ${o.count === 1 ? "entry" : "entries"})`).join(", ")} still ${one ? "holds" : "hold"} data, but the new code no longer names ${one ? "it" : "them"}. Nothing was deleted; if you renamed a collection, read the old one too (or move its entries after a user action), otherwise the app will look empty.`;
}
