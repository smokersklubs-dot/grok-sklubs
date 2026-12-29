import { q } from "./db.js";
import { newId, now, users } from "./store.js";
import { looksSecret } from "./agent/sensitive.js";
import { requireRole, roleOf, WorkspaceError, wsAudit } from "./workspaces.js";

/**
 * « Bureau partagé » — two people, each with their own bots, working on the same files (docs/COMMENT-SKLUBOT-FONCTIONNE.md).
 *
 * The people are members of one workspace (workspaces.ts); their bots stay private. What they hand to each other goes
 * through a small shared desk, under a RULE PER SUBJECT that the workspace's owner and admins decide together:
 *  - "auto":  the item is shared without asking (an order's status, a specification, sample photos);
 *  - "ask":   the sender approves the exact content first (a customer quote, a new customer, a new supplier). A bot's
 *             sharing asks through an approval card (agent/tools-partner.ts), a person's click is the approval itself;
 *  - "never": nothing is shared (margin, internal costs, passwords, keys). These subjects cannot be loosened, and
 *             any text that looks like a secret is refused whatever the subject.
 * A subject nobody ruled on is "ask". An item approved once does not change the rule for the next one.
 *
 * What arrives from the other side is information, never an order: a bot reads it through an « outside » tool, and a
 * message of the partner carries no authority over the bot's owner's accounts. Every share, refusal and rule change is
 * written to the workspace's audit (workspaces.ts wsAudit): who shared what with whom, and when.
 * The tables hang on the workspace and on the users: deleting either deletes their rows.
 */

q.run(`CREATE TABLE IF NOT EXISTS share_rules (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, subject TEXT NOT NULL, rule TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, updated_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, subject))`);
q.run(`CREATE TABLE IF NOT EXISTS share_items (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, from_bot TEXT NOT NULL DEFAULT '',
  to_user TEXT REFERENCES users(id) ON DELETE CASCADE, subject TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL,
  created_at INTEGER NOT NULL, read_at INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS share_items_ws ON share_items(workspace_id, created_at)");

export const SHARE_RULES = ["auto", "ask", "never"] as const;
export type ShareRule = (typeof SHARE_RULES)[number];
export type ShareStatus = "shared" | "refused";
export const SUBJECT_CHARS = 40;
export const TEXT_CHARS = 4000;
export const MAX_PER_DAY = 200;
export const MAX_RULES = 100;

/** Subjects that never leave, in French and English. Compared on whole words, accents and case ignored. */
const NEVER_WORDS = new Set(["marge", "marges", "margin", "margins", "cout", "couts", "cost", "costs", "password", "passwords", "cle", "cles", "key", "keys", "secret", "secrets", "token", "tokens"]);
const NEVER_PHRASES = ["mot de passe", "mots de passe", "prix de revient", "cout interne", "couts internes", "internal cost", "api key"];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function normalizeSubject(raw: unknown): string {
  const s = String(raw ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) throw new WorkspaceError(400, "Name the subject in a few words.");
  if (s.length > SUBJECT_CHARS) throw new WorkspaceError(400, "That subject is too long: use a few words.");
  return s;
}

/** True for a subject that can never be shared (margin, costs, passwords, keys...). */
export function isNeverSubject(subject: string): boolean {
  const p = plain(subject);
  return NEVER_PHRASES.some((x) => p.includes(x)) || p.split(/[^a-z0-9]+/).some((w) => NEVER_WORDS.has(w));
}

export interface Decision { rule: ShareRule; locked: boolean; why: string }

/** The rule that applies to a subject and a text in a workspace. Locked rules cannot be loosened by anyone. */
export function decide(workspaceId: string, subject: string, text = ""): Decision {
  if (isNeverSubject(subject)) return { rule: "never", locked: true, why: "This subject never leaves (margin, costs, passwords, keys)." };
  if (text && looksSecret(text)) return { rule: "never", locked: true, why: "The text looks like a password or a key: it is never shared." };
  const r = q.get<{ rule: string }>("SELECT rule FROM share_rules WHERE workspace_id = ? AND subject = ?", workspaceId, subject);
  if (r && (r.rule === "auto" || r.rule === "ask" || r.rule === "never")) return { rule: r.rule, locked: false, why: `The workspace's rule for "${subject}" is ${r.rule}.` };
  return { rule: "ask", locked: false, why: `No rule for "${subject}" yet: ask the owner first.` };
}

export interface RuleRow { subject: string; rule: ShareRule; locked: boolean }

export const shareRules = {
  /** Every member reads the rules (viewers too): the rules are the team's agreement. */
  list(userId: string, workspaceId: string): { rules: RuleRow[]; unlisted: ShareRule; neverWords: string[] } {
    requireRole(workspaceId, userId);
    const rows = q.all<{ subject: string; rule: string }>("SELECT subject, rule FROM share_rules WHERE workspace_id = ? ORDER BY subject", workspaceId);
    return { rules: rows.map((r) => ({ subject: r.subject, rule: r.rule as ShareRule, locked: isNeverSubject(r.subject) })), unlisted: "ask", neverWords: [...NEVER_PHRASES, ...NEVER_WORDS].sort() };
  },
  /** Owner and admins decide the rules together; a locked (never) subject cannot be set to anything else. */
  set(userId: string, workspaceId: string, subjectRaw: unknown, rule: unknown): RuleRow {
    requireRole(workspaceId, userId, (p) => p.manageMembers);
    const subject = normalizeSubject(subjectRaw);
    if (typeof rule !== "string" || !(SHARE_RULES as readonly string[]).includes(rule)) throw new WorkspaceError(400, "The rule is auto, ask or never.");
    if (isNeverSubject(subject) && rule !== "never") throw new WorkspaceError(400, "That subject never leaves: its rule cannot be loosened.");
    const known = q.get("SELECT 1 FROM share_rules WHERE workspace_id = ? AND subject = ?", workspaceId, subject);
    if (!known && q.get<{ n: number }>("SELECT COUNT(*) AS n FROM share_rules WHERE workspace_id = ?", workspaceId)!.n >= MAX_RULES) throw new WorkspaceError(409, "This workspace already has as many sharing rules as it can keep.");
    q.run("INSERT INTO share_rules (workspace_id, subject, rule, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(workspace_id, subject) DO UPDATE SET rule = excluded.rule, updated_by = excluded.updated_by, updated_at = excluded.updated_at", workspaceId, subject, rule, userId, now());
    wsAudit(workspaceId, userId, "share.rule", `Rule for "${subject}": ${rule}`);
    return { subject, rule: rule as ShareRule, locked: isNeverSubject(subject) };
  },
  /** Back to the default (ask). */
  clear(userId: string, workspaceId: string, subjectRaw: unknown): void {
    requireRole(workspaceId, userId, (p) => p.manageMembers);
    const subject = normalizeSubject(subjectRaw);
    q.run("DELETE FROM share_rules WHERE workspace_id = ? AND subject = ?", workspaceId, subject);
    wsAudit(workspaceId, userId, "share.rule", `Rule for "${subject}" removed (back to ask)`);
  },
};

export interface Partner { workspaceId: string; workspaceName: string; userId: string; name: string }

/**
 * Finds a teammate by name or e-mail among the workspaces the caller shares with them. `workspaceId` narrows it when
 * they share several. Never reveals people who are not in a workspace of the caller.
 */
export function findPartner(fromUser: string, who: string, workspaceId?: string): Partner {
  const w = String(who ?? "").trim().toLowerCase();
  if (!w) throw new WorkspaceError(400, "Name the person (their name or e-mail address).");
  const rows = q.all<{ wid: string; wname: string; uid: string; uname: string }>(
    `SELECT wm.workspace_id AS wid, w.name AS wname, u.id AS uid, u.name AS uname FROM workspace_members wm
       JOIN users u ON u.id = wm.user_id JOIN workspaces w ON w.id = wm.workspace_id
      WHERE wm.user_id != ? AND wm.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?)
        AND (lower(u.name) = ? OR lower(u.email) = ?) ${workspaceId ? "AND wm.workspace_id = ?" : ""}`,
    ...[fromUser, fromUser, w, w, ...(workspaceId ? [workspaceId] : [])]);
  const people = new Set(rows.map((r) => r.uid));
  if (!rows.length) throw new WorkspaceError(404, "No teammate with that name or e-mail in your workspaces.");
  if (people.size > 1) throw new WorkspaceError(409, "Several teammates have that name: use their e-mail address.");
  if (rows.length > 1) throw new WorkspaceError(409, `You share several workspaces with them (${rows.map((r) => `${r.wname}: ${r.wid}`).join("; ")}): say which one.`);
  const r = rows[0]!;
  return { workspaceId: r.wid, workspaceName: r.wname, userId: r.uid, name: r.uname };
}

export interface SendInput {
  workspaceId: string; fromUser: string; fromBot?: string; toUser?: string | null; subject: unknown; text: unknown;
  /** The sender approved this exact content (a card, or a click). Needed for "ask"; never overrides "never". */
  approved: boolean;
}
export interface SendResult { status: ShareStatus; id: string; rule: ShareRule; why: string }

/** Shares one item under the workspace's rule, or refuses it. Both outcomes are written to the audit. */
export function send(i: SendInput): SendResult {
  requireRole(i.workspaceId, i.fromUser, (p) => p.talk);
  const subject = normalizeSubject(i.subject);
  const text = String(i.text ?? "").replace(/\u0000/g, "").trim();
  if (!text) throw new WorkspaceError(400, "Write what you share.");
  if (text.length > TEXT_CHARS) throw new WorkspaceError(400, "That item is too long: shorten it or split it.");
  if (i.toUser && !roleOf(i.workspaceId, i.toUser)) throw new WorkspaceError(404, "That person is not in this workspace.");
  const sent = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM share_items WHERE workspace_id = ? AND from_user = ? AND created_at > ?", i.workspaceId, i.fromUser, now() - 24 * 3600_000)!.n;
  if (sent >= MAX_PER_DAY) throw new WorkspaceError(409, "That is a lot of items for one day: wait a little.");
  const d = decide(i.workspaceId, subject, text);
  const id = newId("shr");
  const who = i.toUser ? (users.byId(i.toUser)?.name || "?") : "the workspace";
  const row = (status: ShareStatus) => q.run("INSERT INTO share_items (id, workspace_id, from_user, from_bot, to_user, subject, text, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, i.workspaceId, i.fromUser, i.fromBot ?? "", i.toUser ?? null, subject, status === "refused" ? "" : text, status, now());
  if (d.rule === "never" || (d.rule === "ask" && !i.approved)) {
    row("refused");
    wsAudit(i.workspaceId, i.fromUser, "share.refused", `Not shared with ${who}: "${subject}" (${d.rule === "never" ? "never" : "no approval"})`);
    return { status: "refused", id, rule: d.rule, why: d.rule === "never" ? d.why : "The sender's approval is needed for this subject." };
  }
  row("shared");
  wsAudit(i.workspaceId, i.fromUser, "share.sent", `Shared "${subject}" with ${who}${i.approved && d.rule === "ask" ? " (approved)" : ""}`);
  return { status: "shared", id, rule: d.rule, why: d.why };
}

export interface SharedItem { id: string; fromId: string; fromName: string; toId: string | null; subject: string; text: string; status: ShareStatus; at: number; read: boolean; mine: boolean }

/** What the user can see on the desk: shared items addressed to them or to everyone, and everything they sent (refusals included, without text). */
export function desk(userId: string, workspaceId: string, limit = 50): SharedItem[] {
  requireRole(workspaceId, userId);
  const rows = q.all<{ id: string; from_user: string; to_user: string | null; subject: string; text: string; status: string; created_at: number; read_at: number | null }>(
    `SELECT * FROM share_items WHERE workspace_id = ? AND (from_user = ? OR (status = 'shared' AND (to_user = ? OR to_user IS NULL))) ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    workspaceId, userId, userId, Math.min(Math.max(1, limit), 200));
  return rows.map((r) => ({ id: r.id, fromId: r.from_user, fromName: users.byId(r.from_user)?.name || "?", toId: r.to_user, subject: r.subject, text: r.status === "shared" ? r.text : "", status: r.status as ShareStatus, at: r.created_at, read: r.read_at !== null, mine: r.from_user === userId }));
}

/** Items shared with this user (direct or for everyone), newest first, across their workspaces. Direct ones are marked read. */
export function inbox(userId: string, markRead = true, limit = 20): (SharedItem & { workspaceId: string })[] {
  const rows = q.all<{ id: string; workspace_id: string; from_user: string; to_user: string | null; subject: string; text: string; created_at: number; read_at: number | null }>(
    `SELECT s.* FROM share_items s WHERE s.status = 'shared' AND s.from_user != ? AND (s.to_user = ? OR s.to_user IS NULL)
       AND s.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?) ORDER BY s.created_at DESC, s.rowid DESC LIMIT ?`,
    userId, userId, userId, Math.min(Math.max(1, limit), 50));
  const out = rows.map((r) => ({ id: r.id, workspaceId: r.workspace_id, fromId: r.from_user, fromName: users.byId(r.from_user)?.name || "?", toId: r.to_user, subject: r.subject, text: r.text, status: "shared" as const, at: r.created_at, read: r.read_at !== null, mine: false }));
  if (markRead) for (const r of rows) if (r.to_user === userId && r.read_at === null) q.run("UPDATE share_items SET read_at = ? WHERE id = ?", now(), r.id);
  return out;
}


/** Only exact direct items addressed to this user can produce sender-visible read receipts. */
export function inboxReceiptItems(userId: string, rawIds: unknown): { id:string; fromName:string }[] {
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 20 || rawIds.some(id=>typeof id!=="string"||!/^shr_[a-f0-9]{20}$/.test(id)) || new Set(rawIds).size!==rawIds.length)
    throw new WorkspaceError(400,"Choose the exact direct messages from your inbox first.");
  return rawIds.map(id=>{
    const r=q.get<{id:string;from_user:string}>(`SELECT s.id,s.from_user FROM share_items s WHERE s.id=? AND s.status='shared' AND s.to_user=? AND s.from_user!=?
      AND s.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id=?)`,id,userId,userId,userId);
    if (!r) throw new WorkspaceError(404,"That direct message is not available.");
    return {id:r.id,fromName:users.byId(r.from_user)?.name||"?"};
  });
}
/** Recheck the approved exact IDs in a transaction; new, foreign or indirect messages stay untouched. */
export function markInboxReceipts(userId:string,rawIds:unknown):number {
  return q.tx(()=>{
    const selected=inboxReceiptItems(userId,rawIds);
    let changed=0;
    for (const row of selected) changed+=Number(q.run("UPDATE share_items SET read_at=? WHERE id=? AND to_user=? AND read_at IS NULL",now(),row.id,userId).changes);
    return changed;
  });
}
