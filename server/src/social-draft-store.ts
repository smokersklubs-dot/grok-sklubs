/**
 * SM01 — Native owner-scoped social content drafts.
 * This module does not publish, schedule, call Postiz, access credentials or execute AI.
 * The authenticated session owner must be supplied by the calling route.
 */
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

export const SOCIAL_PLATFORMS = ["instagram", "facebook", "linkedin", "threads", "x", "tiktok", "youtube", "pinterest", "bluesky", "mastodon"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export type SocialDraft = {
  id: string;
  ownerId: string;
  status: "draft";
  title: string;
  text: string;
  platforms: SocialPlatform[];
  scheduledAt: string | null;
  altText: string;
};
export type StoredSocialDraft = { draft: SocialDraft; revision: number; createdAt: number; updatedAt: number; fingerprint: string };
export class SocialDraftError extends Error {
  constructor(public readonly status: 400 | 404 | 409 | 413, message: string) { super(message); }
}
type Db = Pick<DatabaseSync, "exec" | "prepare">;
type Row = { id: string; owner_id: string; revision: number; json: string; created_at: number; updated_at: number; fingerprint: string };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_DRAFTS = 100;
const MAX_JSON_BYTES = 32 * 1024;
const MAX_HISTORY = 30;
const allowed = new Set<string>(SOCIAL_PLATFORMS);
const title = (v: unknown) => typeof v === "string" ? v.trim() : "";
function clean(userId: string, value: unknown): { draft: SocialDraft; json: string; fingerprint: string } {
  if (!ID.test(userId)) throw new SocialDraftError(400, "Authenticated owner required.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SocialDraftError(400, "Draft object required.");
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !ID.test(v.id)) throw new SocialDraftError(400, "Invalid social draft ID.");
  if (v.status !== "draft") throw new SocialDraftError(400, "Only draft status may be written.");
  if (v.ownerId !== undefined && v.ownerId !== userId) throw new SocialDraftError(404, "Social draft not found.");
  const name = title(v.title);
  if (!name || name.length > 100) throw new SocialDraftError(400, "Title must have 1–100 characters.");
  if (typeof v.text !== "string" || v.text.length > 4000) throw new SocialDraftError(400, "Text must have at most 4000 characters.");
  const body = v.text.trim();
  if (!body) throw new SocialDraftError(400, "Post text is required.");
  if (!Array.isArray(v.platforms) || v.platforms.length > SOCIAL_PLATFORMS.length || v.platforms.some(p => typeof p !== "string" || !allowed.has(p)))
    throw new SocialDraftError(400, "Invalid social platforms.");
  const platforms = [...new Set(v.platforms as SocialPlatform[])];
  if (typeof v.altText !== "string" || v.altText.length > 1500) throw new SocialDraftError(400, "ALT text must have at most 1500 characters.");
  let scheduledAt: string | null = null;
  if (v.scheduledAt !== null && v.scheduledAt !== undefined && v.scheduledAt !== "") {
    if (typeof v.scheduledAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v.scheduledAt))
      throw new SocialDraftError(400, "Schedule needs an ISO date-time with time zone.");
    const parsed = Date.parse(v.scheduledAt);
    if (!Number.isFinite(parsed)) throw new SocialDraftError(400, "Invalid scheduled time.");
    scheduledAt = new Date(parsed).toISOString();
  }
  const draft: SocialDraft = { id: v.id, ownerId: userId, status: "draft", title: name, text: body, platforms, scheduledAt, altText: v.altText };
  const json = JSON.stringify(draft);
  if (Buffer.byteLength(json, "utf8") > MAX_JSON_BYTES) throw new SocialDraftError(413, "Draft is too large.");
  const fingerprint = createHash("sha256").update(JSON.stringify({ text: body, platforms, scheduledAt, altText: v.altText })).digest("hex");
  return { draft, json, fingerprint };
}
export function createSocialDraftStore(db: Db) {
  // Explicit initialization. Do not initialize production database by just importing this module.
  db.exec(`CREATE TABLE IF NOT EXISTS social_drafts (
    owner_id TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
    json TEXT NOT NULL, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id,id));
  CREATE INDEX IF NOT EXISTS social_drafts_by_owner ON social_drafts(owner_id,updated_at);
  CREATE TABLE IF NOT EXISTS social_draft_revisions (
    owner_id TEXT NOT NULL, draft_id TEXT NOT NULL, revision INTEGER NOT NULL, json TEXT NOT NULL, saved_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id,draft_id,revision),
    FOREIGN KEY (owner_id,draft_id) REFERENCES social_drafts(owner_id,id) ON DELETE CASCADE
  );`);
  const owned = (userId: string, id: string) => db.prepare("SELECT * FROM social_drafts WHERE owner_id = ? AND id = ?").get(userId, id) as Row | undefined;
  const toItem = (r: Row): StoredSocialDraft => ({
    draft: JSON.parse(r.json) as SocialDraft, revision:r.revision, createdAt:r.created_at, updatedAt:r.updated_at, fingerprint:r.fingerprint,
  });
  const tx = <T>(fn: () => T): T => { db.exec("BEGIN IMMEDIATE"); try { const result=fn(); db.exec("COMMIT"); return result; } catch(e) { db.exec("ROLLBACK"); throw e; } };
  const append = (ownerId:string,id:string,revision:number,json:string,at:number) => {
    db.prepare("INSERT INTO social_draft_revisions (owner_id,draft_id,revision,json,saved_at) VALUES (?,?,?,?,?)").run(ownerId,id,revision,json,at);
    db.prepare(`DELETE FROM social_draft_revisions WHERE owner_id = ? AND draft_id = ? AND revision NOT IN (
      SELECT revision FROM social_draft_revisions WHERE owner_id = ? AND draft_id = ? ORDER BY revision DESC LIMIT ?)`)
      .run(ownerId,id,ownerId,id,MAX_HISTORY);
  };
  return {
    create(userId:string,input:unknown):StoredSocialDraft {
      const prepared=clean(userId,input);
      return tx(()=>{
        if(owned(userId,prepared.draft.id)) throw new SocialDraftError(409,"Draft already exists.");
        const count=db.prepare("SELECT COUNT(*) AS n FROM social_drafts WHERE owner_id = ?").get(userId) as {n:number};
        if(count.n>=MAX_DRAFTS) throw new SocialDraftError(409,"Draft limit reached.");
        const at=Date.now();
        db.prepare("INSERT INTO social_drafts (owner_id,id,revision,json,fingerprint,created_at,updated_at) VALUES (?,?,1,?,?,?,?)")
          .run(userId,prepared.draft.id,prepared.json,prepared.fingerprint,at,at);
        append(userId,prepared.draft.id,1,prepared.json,at);
        return toItem(owned(userId,prepared.draft.id)!);
      });
    },
    get(userId:string,id:string):StoredSocialDraft|null { const row=owned(userId,id); return row?toItem(row):null; },
    list(userId:string):StoredSocialDraft[] { return (db.prepare("SELECT * FROM social_drafts WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?").all(userId,MAX_DRAFTS) as Row[]).map(toItem); },
    update(userId:string,id:string,expectedRevision:number,input:unknown):StoredSocialDraft {
      const prepared=clean(userId,input);
      if(id!==prepared.draft.id || !Number.isSafeInteger(expectedRevision) || expectedRevision<1) throw new SocialDraftError(400,"Invalid draft ID or revision.");
      return tx(()=>{
        const before=owned(userId,id);
        if(!before) throw new SocialDraftError(404,"Social draft not found.");
        if(before.revision!==expectedRevision) throw new SocialDraftError(409,"Draft changed; reload before saving.");
        const next=expectedRevision+1, at=Date.now();
        db.prepare("UPDATE social_drafts SET revision = ?, json = ?, fingerprint = ?, updated_at = ? WHERE owner_id = ? AND id = ? AND revision = ?")
          .run(next,prepared.json,prepared.fingerprint,at,userId,id,expectedRevision);
        append(userId,id,next,prepared.json,at);
        return toItem(owned(userId,id)!);
      });
    },
    revisions(userId:string,id:string) {
      if(!owned(userId,id)) return [];
      return (db.prepare("SELECT revision, json, saved_at FROM social_draft_revisions WHERE owner_id = ? AND draft_id = ? ORDER BY revision DESC LIMIT ?")
        .all(userId,id,MAX_HISTORY) as { revision:number;json:string;saved_at:number }[])
        .map(row=>({ revision:row.revision, savedAt:row.saved_at, draft:JSON.parse(row.json) as SocialDraft }));
    },
    remove(userId:string,id:string,expectedRevision:number) {
      tx(()=>{
        const before=owned(userId,id);
        if(!before) throw new SocialDraftError(404,"Social draft not found.");
        if(before.revision!==expectedRevision) throw new SocialDraftError(409,"Draft changed; reload before deleting.");
        db.prepare("DELETE FROM social_drafts WHERE owner_id = ? AND id = ?").run(userId,id);
      });
    },
  };
}
