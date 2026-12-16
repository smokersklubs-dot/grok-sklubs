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
