/**
 * Social Studio — persistence (tables of migration 039). Every read and write names its owner: nobody reaches another
 * account's apps, accounts, posts, approvals or media (the routes pass the session's user, never a value from the body).
 *
 * The rules that make publishing safe live here:
 *  - a post has one DELIVERY per chosen account (its variant for that network, its own status and attempts);
 *  - a delivery's CONTENT HASH covers everything sent (account, text, title, link, first comment, media, options, time);
 *  - an APPROVAL is bound to that hash, that account and that time. Any edit that changes the hash revokes it and the
 *    delivery goes back to draft: approve again. Only the owner, in a session, approves (never an agent or a workflow);
 *  - the IDEMPOTENCY KEY is derived from post × account × hash: the same post can never be sent twice for the same
 *    approval, whatever retries, timeouts or restarts happen (social-publisher.ts).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { openValue, sealValue } from "./datakey.js";
import { NETWORKS } from "./social-registry.js";
import { blocking, validatePost, type Issue } from "./social-text.js";
import { isNetworkId, type AccountCtx, type Identity, type MediaRef, type NetworkId, type PostPayload } from "./social-types.js";
import { rollback } from "./sqltx.js";

type Db = Pick<DatabaseSync, "exec" | "prepare">;
export class SocialError extends Error {
  constructor(public readonly status: 400 | 403 | 404 | 409 | 413 | 422 | 502, message: string, public readonly code = "social", public readonly issues?: Record<string, Issue[]>) { super(message); }
}

export type DeliveryStatus = "draft" | "awaiting_approval" | "scheduled" | "publishing" | "published" | "failed" | "needs_check" | "cancelled";
export interface Variant { text?: string; title?: string; options?: Record<string, string>; /** Undefined inherits post media; [] deliberately sends none. */ media?: MediaItem[] }
export interface MediaItem { id: string; alt: string }
export interface PostInput { title?: string; text?: string; link?: string; firstComment?: string; media?: MediaItem[]; scheduledAt?: string | null; campaignId?: string | null; accounts?: string[]; variants?: Record<string, Variant> }

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_POSTS = 2000, MAX_TEXT = 100_000;
const now = () => Date.now();
const j = <T>(s: string | null | undefined, d: T): T => { try { return s ? JSON.parse(s) as T : d; } catch { return d; } };
const str = (v: unknown, max: number, what: string) => {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new SocialError(400, `${what} must be text.`);
  if (v.length > max) throw new SocialError(413, `${what} is too long (${max} characters at most).`);
  return v;
};
const sealJson = (o: Record<string, string>) => sealValue(JSON.stringify(o));
function openJson(s: string): Record<string, string> {
  const o = openValue(s);
  if (!o.ok) throw new SocialError(409, "Stored credentials cannot be opened (data key changed?): connect again.", "sealed");
  return JSON.parse(o.value) as Record<string, string>;
}

const complete = (network: NetworkId, keys: Record<string, string>) => NETWORKS[network].appFields.every((f) => !f.required || !!keys[f.key]);
const envName = (network: NetworkId, key: string) => `SOCIAL_APP_${network.toUpperCase()}_${key.replace(/[A-Z]/g, (c) => "_" + c).toUpperCase()}`;
/**
 * SO01: the publisher's own developer app at a network, set once on the server (SOCIAL_APP_<NETWORK>_<FIELD>, e.g.
 * SOCIAL_APP_INSTAGRAM_CLIENT_ID and SOCIAL_APP_INSTAGRAM_CLIENT_SECRET). With it every user connects in one click
 * through the network's own sign-in page, like the big scheduling tools; nobody has to create a developer app.
 * Null when a required field is missing. The values never reach a browser.
 */
export function sharedAppKeys(network: NetworkId, env: Record<string, string | undefined> = process.env): Record<string, string> | null {
  const m = NETWORKS[network];
  if (!m || !m.appFields.length) return null;
  const keys: Record<string, string> = {};
  for (const f of m.appFields) { const v = env[envName(network, f.key)]?.trim(); if (v) keys[f.key] = v; }
  return complete(network, keys) ? keys : null;
}
export const sharedAppEnvNames = (network: NetworkId) => NETWORKS[network].appFields.map((f) => envName(network, f.key));

export function createSocialStore(db: Db) {
  const tx = <T>(fn: () => T): T => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { rollback(db); throw e; } };
  const get = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as T | undefined;
  const all = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).all(...a) as T[];
  const run = (sql: string, ...a: (string | number | null)[]) => db.prepare(sql).run(...a);

  const audit = (ownerId: string, actor: string, action: string, target = "", detail = "") =>
    run("INSERT INTO social_audit (owner_id, at, actor, action, target, detail) VALUES (?,?,?,?,?,?)", ownerId, now(), actor, action, target, detail.slice(0, 500));

  // ── Developer apps (per owner and network) ─────────────────────────────────────────────────────────────────────
  const apps = {
    /** The owner's own developer app at this network, if they set one (advanced option). */
    ownKeys(ownerId: string, network: NetworkId): Record<string, string> {
      const r = get<{ keys_enc: string }>("SELECT keys_enc FROM social_apps WHERE owner_id = ? AND network = ?", ownerId, network);
      if (!r) return {};
      const v = openValue(r.keys_enc);
      return v.ok ? JSON.parse(v.value) as Record<string, string> : {};
    },
    /** The keys used to connect: the owner's own app when complete, otherwise the server's shared app (sharedAppKeys). */
    keys(ownerId: string, network: NetworkId): Record<string, string> {
      const own = apps.ownKeys(ownerId, network);
      return complete(network, own) ? own : sharedAppKeys(network) ?? own;
    },
    configured(ownerId: string, network: NetworkId): boolean {
      if (!NETWORKS[network].appFields.some((f) => f.required)) return true;
      return complete(network, apps.ownKeys(ownerId, network)) || !!sharedAppKeys(network);
    },
    /** Whether this network can be connected in one click with the server's shared app (no developer step for the user). */
    shared: (network: NetworkId) => !!sharedAppKeys(network),
    save(ownerId: string, network: NetworkId, input: Record<string, unknown>) {
      const m = NETWORKS[network];
      const before = apps.ownKeys(ownerId, network);
      const keys: Record<string, string> = {};
      for (const f of m.appFields) {
        const v = input[f.key];
        // A secret left empty keeps the one stored (the browser never sees it back).
        keys[f.key] = typeof v === "string" && v.trim() ? v.trim().slice(0, 2000) : f.secret ? before[f.key] ?? "" : "";
        if (f.required && !keys[f.key]) throw new SocialError(400, `${f.key} is required.`, "missing_field");
      }
      run("INSERT INTO social_apps (owner_id, network, keys_enc, updated_at) VALUES (?,?,?,?) ON CONFLICT(owner_id, network) DO UPDATE SET keys_enc = excluded.keys_enc, updated_at = excluded.updated_at", ownerId, network, sealJson(keys), now());
      audit(ownerId, "user", "app.save", network);
    },
    remove(ownerId: string, network: NetworkId) { run("DELETE FROM social_apps WHERE owner_id = ? AND network = ?", ownerId, network); audit(ownerId, "user", "app.remove", network); },
    /** What the browser may see of the keys: which are set, never a secret's value. */
    view(ownerId: string, network: NetworkId) {
      const k = apps.ownKeys(ownerId, network); // never the server's shared keys
      return Object.fromEntries(NETWORKS[network].appFields.map((f) => [f.key, f.secret ? (k[f.key] ? "•••• enregistré" : "") : k[f.key] ?? ""]));
    },
  };

  // ── Accounts ───────────────────────────────────────────────────────────────────────────────────────────────────
  type AccountRow = { id: string; owner_id: string; network: string; external_id: string; handle: string; display_name: string; creds_enc: string; scopes: string; meta: string; status: string; last_error: string | null; expires_at: number | null; created_at: number; updated_at: number };
  const publicAccount = (r: AccountRow) => ({ id: r.id, network: r.network as NetworkId, externalId: r.external_id, handle: r.handle, displayName: r.display_name, scopes: j<string[]>(r.scopes, []), meta: j<Record<string, string>>(r.meta, {}), status: r.status, lastError: r.last_error, expiresAt: r.expires_at, createdAt: r.created_at });
  const accounts = {
    row: (ownerId: string, id: string) => get<AccountRow>("SELECT * FROM social_accounts WHERE owner_id = ? AND id = ?", ownerId, id),
    list: (ownerId: string) => all<AccountRow>("SELECT * FROM social_accounts WHERE owner_id = ? AND status != 'revoked' ORDER BY network, handle", ownerId).map(publicAccount),
    upsert(ownerId: string, network: NetworkId, idn: Identity, actor = "user") {
      const existing = get<AccountRow>("SELECT * FROM social_accounts WHERE owner_id = ? AND network = ? AND external_id = ?", ownerId, network, idn.externalId);
      const id = existing?.id ?? "sa_" + randomUUID().replace(/-/g, "").slice(0, 20);
      const t = now();
      run(`INSERT INTO social_accounts (id, owner_id, network, external_id, handle, display_name, creds_enc, scopes, meta, status, last_error, expires_at, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,'connected',NULL,?,?,?)
           ON CONFLICT(owner_id, network, external_id) DO UPDATE SET handle = excluded.handle, display_name = excluded.display_name, creds_enc = excluded.creds_enc,
             scopes = excluded.scopes, meta = excluded.meta, status = 'connected', last_error = NULL, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
        id, ownerId, network, idn.externalId, idn.handle.slice(0, 200), idn.displayName.slice(0, 200), sealJson(idn.creds), JSON.stringify(idn.scopes ?? []), JSON.stringify(idn.meta ?? {}), idn.expiresAt ?? null, t, t);
      audit(ownerId, actor, "account.connect", id, `${network} ${idn.handle}`);
      return publicAccount(accounts.row(ownerId, id)!);
    },
    /** The account as a module needs it for one call: credentials opened, the owner's app keys alongside. */
    ctx(ownerId: string, id: string): AccountCtx {
      const r = accounts.row(ownerId, id);
      if (!r || r.status === "revoked") throw new SocialError(404, "Social account not found.");
      const network = r.network as NetworkId;
      return { id: r.id, ownerId, network, externalId: r.external_id, handle: r.handle, meta: j(r.meta, {}), creds: openJson(r.creds_enc), app: apps.keys(ownerId, network) };
    },
    setCreds(ownerId: string, id: string, creds: Record<string, string>, expiresAt: number | null | undefined) {
      run("UPDATE social_accounts SET creds_enc = ?, expires_at = ?, status = 'connected', last_error = NULL, updated_at = ? WHERE owner_id = ? AND id = ?", sealJson(creds), expiresAt ?? null, now(), ownerId, id);
    },
    mark(ownerId: string, id: string, status: "connected" | "needs_reauth", error: string | null) {
      run("UPDATE social_accounts SET status = ?, last_error = ?, updated_at = ? WHERE owner_id = ? AND id = ?", status, error?.slice(0, 300) ?? null, now(), ownerId, id);
    },
    /** Disconnect: credentials erased, future deliveries of this account cancelled (published ones keep their history). */
    revoke(ownerId: string, id: string, actor = "user") {
      return tx(() => {
        const r = accounts.row(ownerId, id);
        if (!r) throw new SocialError(404, "Social account not found.");
        run("UPDATE social_accounts SET status = 'revoked', creds_enc = ?, updated_at = ? WHERE owner_id = ? AND id = ?", sealJson({}), now(), ownerId, id);
        // Preserve the record of an uncertain network effect even after disconnecting; never reopen it blindly.
        run("UPDATE social_deliveries SET status = 'needs_check', last_error = 'account disconnected; check the network before retrying', next_try_at = NULL WHERE owner_id = ? AND account_id = ? AND (status = 'needs_check' OR (status = 'scheduled' AND reconcile = 1))", ownerId, id);
        const n = run("UPDATE social_deliveries SET status = 'cancelled', last_error = 'account disconnected', next_try_at = NULL WHERE owner_id = ? AND account_id = ? AND status IN ('draft','awaiting_approval','scheduled')", ownerId, id).changes;
        run("UPDATE social_approvals SET status = 'revoked', decided_at = ?, note = 'account disconnected' WHERE owner_id = ? AND account_id = ? AND status IN ('pending','approved')", now(), ownerId, id);
        audit(ownerId, actor, "account.revoke", id, `${r.network} ${r.handle}; ${n} delivery(ies) cancelled`);
        return { cancelled: Number(n) };
      });
    },
  };

  // ── OAuth state (10 minutes, one use) ──────────────────────────────────────────────────────────────────────────
  const hashState = (s: string) => createHash("sha256").update(s).digest("hex");
  const oauth = {
    begin(ownerId: string, network: NetworkId, verifier: string): string {
      const state = randomBytes(24).toString("base64url");
      run("DELETE FROM social_oauth_pending WHERE created_at < ?", now() - 600_000);
      run("INSERT INTO social_oauth_pending (state_hash, owner_id, network, verifier_enc, created_at) VALUES (?,?,?,?,?)", hashState(state), ownerId, network, sealValue(verifier), now());
      return state;
    },
    /** The pending sign-in for this state, only for the same owner, removed on read (a state works once). */
    take(ownerId: string, state: string): { network: NetworkId; verifier: string } | null {
      const r = get<{ owner_id: string; network: string; verifier_enc: string; created_at: number }>("SELECT * FROM social_oauth_pending WHERE state_hash = ?", hashState(state));
      if (!r || r.owner_id !== ownerId || r.created_at < now() - 600_000 || !isNetworkId(r.network)) return null;
      run("DELETE FROM social_oauth_pending WHERE state_hash = ?", hashState(state));
      const v = openValue(r.verifier_enc);
      return v.ok ? { network: r.network, verifier: v.value } : null;
    },
  };

  // ── Media (chosen from the library or an https address) ────────────────────────────────────────────────────────
  type MediaRow = { id: string; owner_id: string; source: string; ref: string; name: string; mime: string; kind: string; bytes: number | null; token: string; created_at: number };
  const media = {
    add(ownerId: string, m: { source: "library" | "url"; ref: string; name: string; mime: string; kind: "image" | "video"; bytes?: number | null }) {
      const id = "sm_" + randomUUID().replace(/-/g, "").slice(0, 20), token = randomBytes(24).toString("base64url");
      run("INSERT INTO social_media (id, owner_id, source, ref, name, mime, kind, bytes, token, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)", id, ownerId, m.source, m.ref, m.name.slice(0, 200), m.mime, m.kind, m.bytes ?? null, token, now());
      return media.one(ownerId, id)!;
    },
    findLibrary: (ownerId: string, ref: string, bytes: number) => get<MediaRow>("SELECT * FROM social_media WHERE owner_id = ? AND source = 'library' AND ref = ? AND bytes = ? ORDER BY created_at DESC LIMIT 1",ownerId,ref,bytes),
    one: (ownerId: string, id: string) => get<MediaRow>("SELECT * FROM social_media WHERE owner_id = ? AND id = ?", ownerId, id),
    list: (ownerId: string) => all<MediaRow>("SELECT * FROM social_media WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200", ownerId),
    byToken: (token: string) => get<MediaRow>("SELECT * FROM social_media WHERE token = ?", token),
  };
  let publicUrl = (m: MediaRow) => m.source === "url" ? m.ref : `/social-media/${m.token}/${encodeURIComponent(m.name)}`;
  const setPublicUrl = (fn: typeof publicUrl) => { publicUrl = fn; };
  const mediaView = (ownerId: string, items: MediaItem[]) => items.map(m => {
    const row = media.one(ownerId, m.id);
    return { ...m, name: row?.name ?? "?", kind: row?.kind ?? "image", mime: row?.mime ?? "", url: row ? publicUrl(row) : "", bytes: row?.bytes ?? null };
  });
  const cleanMedia = (ownerId: string, items: unknown): MediaItem[] => {
    if (!Array.isArray(items) || items.some(m => !m || typeof m.id !== "string" || !media.one(ownerId, m.id))) throw new SocialError(400, "Unknown media.", "bad_media");
    if (items.length > 35) throw new SocialError(413, "Use at most 35 media per draft.", "bad_media");
    return items.map(m => ({ id: m.id, alt: str(m.alt, 1500, "ALT text") }));
  };
  const mediaRefs = (ownerId: string, items: MediaItem[]): MediaRef[] => items.map((it) => {
    const m = media.one(ownerId, it.id);
    if (!m) throw new SocialError(404, "Media not found.");
    return { url: publicUrl(m), kind: m.kind as "image" | "video", mime: m.mime, bytes: m.bytes ?? undefined, alt: it.alt, name: m.name };
  });

  // ── Posts and deliveries ───────────────────────────────────────────────────────────────────────────────────────
  type PostRow = { id: string; owner_id: string; campaign_id: string | null; title: string; text: string; link: string; first_comment: string; media: string; scheduled_at: number | null; created_by: string; revision: number; created_at: number; updated_at: number };
  type DeliveryRow = { post_id: string; account_id: string; owner_id: string; variant: string; content_hash: string; status: DeliveryStatus; idem_key: string; reconcile: number; external_id: string | null; external_url: string | null; remote_status: string | null; attempts: number; next_try_at: number | null; lease_until: number | null; last_error: string | null; published_at: number | null; verified_at: number | null };
  const postRow = (ownerId: string, id: string) => get<PostRow>("SELECT * FROM social_posts WHERE owner_id = ? AND id = ?", ownerId, id);

  const effectiveMedia = (p: PostRow, v: Variant): MediaItem[] => v.media ?? j<MediaItem[]>(p.media, []);
  /** One delivery's exact payload (what the network will receive). */
  function payloadOf(p: PostRow, d: { account_id: string; variant: string }): PostPayload {
    const v = j<Variant>(d.variant, {});
    return {
      text: v.text ?? p.text, title: v.title ?? (p.title || undefined), link: p.link || undefined, firstComment: p.first_comment || undefined,
      media: mediaRefs(p.owner_id, effectiveMedia(p, v)), options: v.options ?? {},
      scheduledAt: p.scheduled_at ? new Date(p.scheduled_at).toISOString() : null,
    };
  }
  /** The hash an approval is bound to: everything sent, the account and the time. */
  function contentHash(p: PostRow, d: { account_id: string; variant: string }): string {
    const v = j<Variant>(d.variant, {});
    return createHash("sha256").update(JSON.stringify({
      a: d.account_id, t: v.text ?? p.text, ti: v.title ?? p.title, l: p.link, c: p.first_comment, m: effectiveMedia(p, v), o: v.options ?? {}, at: p.scheduled_at,
    })).digest("hex");
  }
  const idemKey = (postId: string, accountId: string, hash: string) => createHash("sha256").update(`${postId}|${accountId}|${hash}`).digest("hex").slice(0, 40);

  function issuesOf(ownerId: string, p: PostRow, d: DeliveryRow | { account_id: string; variant: string }): Issue[] {
    const a = accounts.row(ownerId, d.account_id);
    const mod = a ? NETWORKS[a.network as NetworkId] : undefined;
    if (!a || !mod) return [{ code: "accountGone", blocking: true }];
    const caps = { ...mod.caps };
    const meta = j<Record<string, string>>(a.meta, {});
    if (meta.maxChars && Number(meta.maxChars) > 0) caps.maxChars = Number(meta.maxChars);
    const out = validatePost(caps, payloadOf(p, d));
    if (a.status !== "connected") out.push({ code: "needsReauth", blocking: true });
    return out;
  }

  const deliveries = (ownerId: string, postId: string) => all<DeliveryRow>("SELECT * FROM social_deliveries WHERE owner_id = ? AND post_id = ? ORDER BY account_id", ownerId, postId);
  const deliveryView = (ownerId: string, p: PostRow, d: DeliveryRow) => {
    const a = accounts.row(ownerId, d.account_id);
    const approval = get<{ id: string; status: string; requested_by: string; decided_by: string | null; decided_at: number | null }>("SELECT id, status, requested_by, decided_by, decided_at FROM social_approvals WHERE owner_id = ? AND post_id = ? AND account_id = ? ORDER BY requested_at DESC LIMIT 1", ownerId, p.id, d.account_id);
    const { media: override, ...variant } = j<Variant>(d.variant, {});
    return {
      accountId: d.account_id, network: a?.network ?? null, handle: a?.handle ?? "?", variant: { ...variant, ...(override !== undefined ? { media: mediaView(ownerId, override) } : {}) }, contentHash: d.content_hash, status: d.status,
      externalId: d.external_id, externalUrl: d.external_url, remoteStatus: d.remote_status, attempts: d.attempts, nextTryAt: d.next_try_at, lastError: d.last_error,
      publishedAt: d.published_at, verifiedAt: d.verified_at, approval: approval ?? null, issues: issuesOf(ownerId, p, d),
      metrics: j<Record<string, number> | null>(get<{ json: string }>("SELECT json FROM social_metrics WHERE post_id = ? AND account_id = ? AND owner_id = ?", p.id, d.account_id, ownerId)?.json, null),
    };
  };
  /** A post's overall status, from its deliveries. */
  function overall(ds: DeliveryRow[]): string {
    if (!ds.length) return "draft";
    const s = new Set(ds.map((d) => d.status));
    if (s.size === 1) return [...s][0];
    if (s.has("publishing")) return "publishing";
    if (s.has("needs_check")) return "needs_check";
    if (s.has("published") && (s.has("failed") || s.has("cancelled"))) return "partial";
    if (s.has("awaiting_approval")) return "awaiting_approval";
    if (s.has("failed")) return "failed";
    if (s.has("scheduled")) return "scheduled";
    if (s.has("published")) return "published";
    return "draft";
  }
  const postView = (r: PostRow) => {
    const ds = deliveries(r.owner_id, r.id);
    return {
      id: r.id, campaignId: r.campaign_id, title: r.title, text: r.text, link: r.link, firstComment: r.first_comment,
      media: mediaView(r.owner_id, j<MediaItem[]>(r.media, [])),
      scheduledAt: r.scheduled_at ? new Date(r.scheduled_at).toISOString() : null, createdBy: r.created_by, revision: r.revision,
      createdAt: r.created_at, updatedAt: r.updated_at, status: overall(ds), deliveries: ds.map((d) => deliveryView(r.owner_id, r, d)),
    };
  };

  function cleanInput(ownerId: string, input: PostInput, before?: PostRow) {
    const title = str(input.title ?? before?.title, 300, "Title").trim();
    const text = str(input.text ?? before?.text, MAX_TEXT, "Text");
    const link = str(input.link ?? before?.link, 2000, "Link").trim();
    if (link && !/^https:\/\/[^\s]+$/.test(link)) throw new SocialError(400, "The link must start with https://.", "bad_link");
    const firstComment = str(input.firstComment ?? before?.first_comment, 8000, "First comment");
    const mediaItems = input.media !== undefined ? input.media : j<MediaItem[]>(before?.media, []);
    const mediaJson = JSON.stringify(cleanMedia(ownerId, mediaItems));
    let scheduledAt: number | null = before?.scheduled_at ?? null;
    if (input.scheduledAt !== undefined) {
      if (input.scheduledAt === null || input.scheduledAt === "") scheduledAt = null;
      else {
        if (typeof input.scheduledAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(input.scheduledAt)) throw new SocialError(400, "The time needs an ISO date-time with its time zone.", "bad_time");
        scheduledAt = Date.parse(input.scheduledAt);
      }
    }
    let campaignId = before?.campaign_id ?? null;
    if (input.campaignId !== undefined) {
      campaignId = input.campaignId || null;
      if (campaignId && !get("SELECT 1 FROM social_campaigns WHERE owner_id = ? AND id = ?", ownerId, campaignId)) throw new SocialError(404, "Campaign not found.");
    }
    return { title, text, link, firstComment, mediaJson, scheduledAt, campaignId };
  }

  /** Brings each delivery's hash up to date; a changed hash revokes its approval and puts the delivery back to draft. */
  function rehash(ownerId: string, postId: string, actor: string): number {
    const p = postRow(ownerId, postId)!;
    let revoked = 0;
    for (const d of deliveries(ownerId, postId)) {
      const h = contentHash(p, d);
      if (h === d.content_hash) continue;
      if (d.status === "publishing" || d.status === "published") continue;
      const was = d.status;
      run("UPDATE social_deliveries SET content_hash = ?, idem_key = ?, status = CASE WHEN status IN ('awaiting_approval','scheduled','needs_check','failed') THEN 'draft' ELSE status END, next_try_at = NULL, reconcile = 0 WHERE owner_id = ? AND post_id = ? AND account_id = ?",
        h, idemKey(postId, d.account_id, h), ownerId, postId, d.account_id);
      const n = Number(run("UPDATE social_approvals SET status = 'revoked', decided_at = ?, note = 'content changed' WHERE owner_id = ? AND post_id = ? AND account_id = ? AND status IN ('pending','approved')", now(), ownerId, postId, d.account_id).changes);
      if (n || was !== "draft") { revoked += n; audit(ownerId, actor, "approval.revoked", `${postId}/${d.account_id}`, "content changed after approval request"); }
    }
    return revoked;
  }

  function setAccounts(ownerId: string, postId: string, ids: string[], variants: Record<string, Variant> | undefined) {
    const p = postRow(ownerId, postId)!;
    const want = [...new Set(ids)].slice(0, 30);
    for (const id of want) {
      const a = accounts.row(ownerId, id);
      if (!a || a.status === "revoked") throw new SocialError(404, "Social account not found.");
    }
    const have = deliveries(ownerId, postId);
    for (const d of have) {
      if (want.includes(d.account_id)) continue;
      if (d.status === "publishing" || d.status === "published") throw new SocialError(409, "A delivery already sent cannot be removed from the post.", "sent");
      run("DELETE FROM social_deliveries WHERE owner_id = ? AND post_id = ? AND account_id = ?", ownerId, postId, d.account_id);
      run("UPDATE social_approvals SET status = 'revoked', decided_at = ?, note = 'account removed from post' WHERE owner_id = ? AND post_id = ? AND account_id = ? AND status IN ('pending','approved')", now(), ownerId, postId, d.account_id);
    }
    for (const id of want) {
      const raw = variants?.[id];
      const v: Variant = raw ? { ...(raw.text !== undefined ? { text: str(raw.text, MAX_TEXT, "Variant text") } : {}), ...(raw.title !== undefined ? { title: str(raw.title, 300, "Variant title") } : {}), ...(raw.media !== undefined ? { media: cleanMedia(ownerId, raw.media) } : {}), ...(raw.options ? { options: Object.fromEntries(Object.entries(raw.options).slice(0, 10).map(([k, val]) => [k.slice(0, 40), str(val, 300, "Option")])) } : {}) } : {};
      const existing = have.find((d) => d.account_id === id);
      if (existing) { if (raw) run("UPDATE social_deliveries SET variant = ? WHERE owner_id = ? AND post_id = ? AND account_id = ?", JSON.stringify(v), ownerId, postId, id); continue; }
      const h = contentHash(p, { account_id: id, variant: JSON.stringify(v) });
      run("INSERT INTO social_deliveries (post_id, account_id, owner_id, variant, content_hash, status, idem_key) VALUES (?,?,?,?,?,'draft',?)", postId, id, ownerId, JSON.stringify(v), h, idemKey(postId, id, h));
    }
  }

  const posts = {
    view: (ownerId: string, id: string) => { const r = postRow(ownerId, id); return r ? postView(r) : null; },
    list(ownerId: string, opts: { from?: number; to?: number; campaignId?: string } = {}) {
      const rows = all<PostRow>("SELECT * FROM social_posts WHERE owner_id = ? ORDER BY COALESCE(scheduled_at, updated_at) DESC LIMIT 500", ownerId)
        .filter((r) => (!opts.campaignId || r.campaign_id === opts.campaignId) && (opts.from === undefined || (r.scheduled_at ?? r.updated_at) >= opts.from) && (opts.to === undefined || (r.scheduled_at ?? r.updated_at) <= opts.to));
      return rows.map(postView);
    },
    create(ownerId: string, input: PostInput, createdBy: string) {
      if (!ID.test(ownerId)) throw new SocialError(400, "Authenticated owner required.");
      return tx(() => {
        const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM social_posts WHERE owner_id = ?", ownerId)!.n;
        if (n >= MAX_POSTS) throw new SocialError(409, "Post limit reached.", "limit");
        const c = cleanInput(ownerId, input);
        const id = "sp_" + randomUUID().replace(/-/g, "").slice(0, 20), t = now();
        run("INSERT INTO social_posts (id, owner_id, campaign_id, title, text, link, first_comment, media, scheduled_at, created_by, revision, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)",
          id, ownerId, c.campaignId, c.title, c.text, c.link, c.firstComment, c.mediaJson, c.scheduledAt, createdBy.slice(0, 80), t, t);
        if (input.accounts) setAccounts(ownerId, id, input.accounts, input.variants);
        audit(ownerId, createdBy, "post.create", id, c.title || c.text.slice(0, 60));
        return postView(postRow(ownerId, id)!);
      });
    },
    /** An edit; `expectedRevision` refuses a stale save (409). Every changed hash revokes its approval. */
    update(ownerId: string, id: string, expectedRevision: number, input: PostInput, actor: string) {
      return tx(() => {
        const before = postRow(ownerId, id);
        if (!before) throw new SocialError(404, "Post not found.");
        if (before.revision !== expectedRevision) throw new SocialError(409, "The post changed meanwhile; reload before saving.", "stale");
        const currentDeliveries = deliveries(ownerId, id);
        if (currentDeliveries.some((d) => d.status === "publishing")) throw new SocialError(409, "The post is being published right now.", "publishing");
        if (currentDeliveries.some((d) => d.status === "needs_check" || d.reconcile)) throw new SocialError(409, "Check the uncertain delivery on the network before editing.", "needs_check");
        const c = cleanInput(ownerId, input, before);
        run("UPDATE social_posts SET campaign_id = ?, title = ?, text = ?, link = ?, first_comment = ?, media = ?, scheduled_at = ?, revision = revision + 1, updated_at = ? WHERE owner_id = ? AND id = ?",
          c.campaignId, c.title, c.text, c.link, c.firstComment, c.mediaJson, c.scheduledAt, now(), ownerId, id);
        if (input.accounts || input.variants) setAccounts(ownerId, id, input.accounts ?? deliveries(ownerId, id).map((d) => d.account_id), input.variants);
        // A shared edit and the effective media override must not rewrite a delivery already sent.
        const updated = postRow(ownerId, id)!;
        for (const prior of currentDeliveries.filter(d => d.status === "published")) {
          const next = deliveries(ownerId, id).find(d => d.account_id === prior.account_id);
          if (!next || contentHash(before, prior) !== contentHash(updated, next))
            throw new SocialError(409, "A delivery already sent cannot be modified.", "sent");
        }
        const revoked = rehash(ownerId, id, actor);
        audit(ownerId, actor, "post.update", id, revoked ? `${revoked} approval(s) revoked` : "");
        return postView(postRow(ownerId, id)!);
      });
    },
    /** Moves a post in time (calendar drag): an edit like any other — its approvals are revoked. */
    reschedule(ownerId: string, id: string, expectedRevision: number, scheduledAt: string, actor: string) {
      return posts.update(ownerId, id, expectedRevision, { scheduledAt }, actor);
    },
    remove(ownerId: string, id: string, actor: string) {
      return tx(() => {
        const ds = deliveries(ownerId, id);
        if (!postRow(ownerId, id)) throw new SocialError(404, "Post not found.");
        if (ds.some((d) => d.status === "publishing")) throw new SocialError(409, "The post is being published right now.", "publishing");
        if (ds.some((d) => d.status === "needs_check" || d.reconcile)) throw new SocialError(409, "Check the uncertain delivery on the network before removing it.", "needs_check");
        if (ds.some((d) => d.status === "published")) throw new SocialError(409, "Part of this post is published: delete it on the network first, or keep it in the history.", "published");
        run("DELETE FROM social_posts WHERE owner_id = ? AND id = ?", ownerId, id);
        audit(ownerId, actor, "post.delete", id);
      });
    },
    /** Asks the owner to approve each delivery as it is now. Refused when something would block publishing. */
    requestApproval(ownerId: string, id: string, actor: string) {
      return tx(() => {
        const p = postRow(ownerId, id);
        if (!p) throw new SocialError(404, "Post not found.");
        const ds = deliveries(ownerId, id).filter((d) => d.status === "draft" || d.status === "failed");
        if (!ds.length) throw new SocialError(400, "Choose at least one account (not yet sent) first.", "no_accounts");
        if (!p.scheduled_at) throw new SocialError(400, "Choose a publication time first.", "no_time");
        const bad: Record<string, Issue[]> = {};
        for (const d of ds) { const iss = issuesOf(ownerId, p, d); if (blocking(iss)) bad[d.account_id] = iss; }
        if (Object.keys(bad).length) throw new SocialError(422, "Some networks would refuse this post: fix it first.", "invalid", bad);
        for (const d of ds) {
          run("UPDATE social_approvals SET status = 'revoked', decided_at = ?, note = 'superseded' WHERE owner_id = ? AND post_id = ? AND account_id = ? AND status IN ('pending','approved')", now(), ownerId, id, d.account_id);
          run("INSERT INTO social_approvals (id, owner_id, post_id, account_id, content_hash, scheduled_at, requested_by, requested_at, status) VALUES (?,?,?,?,?,?,?,?,'pending')",
            "ap_" + randomUUID().replace(/-/g, "").slice(0, 20), ownerId, id, d.account_id, d.content_hash, p.scheduled_at, actor.slice(0, 80), now());
          run("UPDATE social_deliveries SET status = 'awaiting_approval', last_error = NULL WHERE owner_id = ? AND post_id = ? AND account_id = ?", ownerId, id, d.account_id);
        }
        audit(ownerId, actor, "approval.request", id, `${ds.length} account(s)`);
        return postView(postRow(ownerId, id)!);
      });
    },
    /**
     * The owner's decision on the pending approvals of a post (all, or `accountIds`). `expectHash` (per account, what the
     * owner saw) must still match: if the content moved between showing and clicking, nothing is approved.
     */
    decide(ownerId: string, id: string, decision: "approved" | "rejected", decidedBy: string, opts: { accountIds?: string[]; expectHash?: Record<string, string>; note?: string } = {}) {
      if (!decidedBy.startsWith("user:")) throw new SocialError(403, "Only the owner, signed in, decides on a publication.", "not_owner");
      return tx(() => {
        const p = postRow(ownerId, id);
        if (!p) throw new SocialError(404, "Post not found.");
        const candidates = deliveries(ownerId, id).filter((d) => d.status === "awaiting_approval" && (!opts.accountIds || opts.accountIds.includes(d.account_id)));
        // A provider can become unavailable between requesting approval and the owner's decision.
        // Re-run exactly the same preflight as requestApproval/publisher within this transaction;
        // never schedule only part of the selected set or change an unusable delivery's approval.
        if (decision === "approved") {
          const bad: Record<string, Issue[]> = {};
          for (const d of candidates) {
            const issues = issuesOf(ownerId, p, d);
            if (blocking(issues)) bad[d.account_id] = issues;
          }
          if (Object.keys(bad).length) throw new SocialError(422, "Some networks would refuse this post: fix it first.", "invalid", bad);
        }
        let done = 0;
        for (const d of candidates) {
          const ap = get<{ id: string; content_hash: string; scheduled_at: number }>("SELECT id, content_hash, scheduled_at FROM social_approvals WHERE owner_id = ? AND post_id = ? AND account_id = ? AND status = 'pending' ORDER BY requested_at DESC LIMIT 1", ownerId, id, d.account_id);
          if (!ap) continue;
          const current = contentHash(p, d);
          if (ap.content_hash !== current || ap.scheduled_at !== p.scheduled_at || (opts.expectHash !== undefined && opts.expectHash[d.account_id] !== current)) {
            throw new SocialError(409, "The content changed since the approval was requested: review it again.", "hash_mismatch");
          }
          run("UPDATE social_approvals SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?", decision, decidedBy, now(), opts.note?.slice(0, 300) ?? null, ap.id);
          if (decision === "approved") run("UPDATE social_deliveries SET status = 'scheduled', next_try_at = ?, attempts = 0, last_error = NULL WHERE owner_id = ? AND post_id = ? AND account_id = ?", p.scheduled_at, ownerId, id, d.account_id);
          else run("UPDATE social_deliveries SET status = 'draft', next_try_at = NULL, last_error = ? WHERE owner_id = ? AND post_id = ? AND account_id = ?", opts.note ? `refused: ${opts.note.slice(0, 200)}` : "refused", ownerId, id, d.account_id);
          done++;
          audit(ownerId, decidedBy, `approval.${decision}`, `${id}/${d.account_id}`, current.slice(0, 16));
        }
        if (!done) throw new SocialError(409, "Nothing waits for approval on this post.", "nothing_pending");
        return postView(postRow(ownerId, id)!);
      });
    },
    /** Cancels what has not been sent (scheduled, waiting): the approval goes with it. */
    cancel(ownerId: string, id: string, actor: string) {
      return tx(() => {
        if (!postRow(ownerId, id)) throw new SocialError(404, "Post not found.");
        run("UPDATE social_deliveries SET status = 'needs_check', next_try_at = NULL, last_error = 'cancelled; check the network before retrying' WHERE owner_id = ? AND post_id = ? AND (status = 'needs_check' OR (status = 'scheduled' AND reconcile = 1))", ownerId, id);
        const n = run("UPDATE social_deliveries SET status = 'cancelled', next_try_at = NULL WHERE owner_id = ? AND post_id = ? AND status IN ('awaiting_approval','scheduled','draft','failed')", ownerId, id).changes;
        run("UPDATE social_approvals SET status = 'revoked', decided_at = ?, note = 'cancelled' WHERE owner_id = ? AND post_id = ? AND status IN ('pending','approved')", now(), ownerId, id);
        audit(ownerId, actor, "post.cancel", id, `${n} delivery(ies)`);
        return postView(postRow(ownerId, id)!);
      });
    },
    /** A cancelled post back to draft (to edit and submit again). */
    reopen(ownerId: string, id: string, actor: string) {
      return tx(() => {
        if (!postRow(ownerId, id)) throw new SocialError(404, "Post not found.");
        run("UPDATE social_deliveries SET status = 'draft', last_error = NULL WHERE owner_id = ? AND post_id = ? AND status = 'cancelled'", ownerId, id);
        audit(ownerId, actor, "post.reopen", id);
        return postView(postRow(ownerId, id)!);
      });
    },
    /**
     * A delivery « à vérifier » (the network may have it, and could not be asked): the owner looked on the network and
     * says it is there (with its link), or that it is not and the same approved content may be sent again.
     */
    resolveCheck(ownerId: string, id: string, accountId: string, found: boolean, decidedBy: string, url?: string) {
      if (!decidedBy.startsWith("user:")) throw new SocialError(403, "Only the owner decides.", "not_owner");
      return tx(() => {
        const d = get<DeliveryRow>("SELECT * FROM social_deliveries WHERE owner_id = ? AND post_id = ? AND account_id = ?", ownerId, id, accountId);
        if (!d) throw new SocialError(404, "Post not found.");
        if (d.status !== "needs_check") throw new SocialError(409, "This delivery is not waiting for a check.", "not_check");
        if (found) {
          const link = url && /^https:\/\/\S+$/.test(url) ? url : null;
          run("UPDATE social_deliveries SET status = 'published', external_url = ?, published_at = ?, reconcile = 0, last_error = NULL WHERE owner_id = ? AND post_id = ? AND account_id = ?", link, now(), ownerId, id, accountId);
        } else {
          const p = postRow(ownerId, id)!;
          const approved = !!pub.approval(p, d) && accounts.row(ownerId, accountId)?.status === "connected";
          run("UPDATE social_deliveries SET status = ?, next_try_at = ?, reconcile = 0, last_error = NULL WHERE owner_id = ? AND post_id = ? AND account_id = ?", approved ? "scheduled" : "draft", approved ? now() : null, ownerId, id, accountId);
        }
        audit(ownerId, decidedBy, found ? "check.found" : "check.retry", `${id}/${accountId}`);
        return postView(postRow(ownerId, id)!);
      });
    },
    issues(ownerId: string, id: string) {
      const p = postRow(ownerId, id);
      if (!p) throw new SocialError(404, "Post not found.");
      return Object.fromEntries(deliveries(ownerId, id).map((d) => [d.account_id, issuesOf(ownerId, p, d)]));
    },
  };

  // ── Campaigns ──────────────────────────────────────────────────────────────────────────────────────────────────
  type CampaignRow = { id: string; owner_id: string; name: string; goal: string; color: string; starts_at: number | null; ends_at: number | null; created_at: number; updated_at: number };
  const COLORS = ["lavender", "rose", "mint", "sky", "peach"];
  const campaigns = {
    list: (ownerId: string) => all<CampaignRow & { posts: number }>("SELECT c.*, (SELECT COUNT(*) FROM social_posts p WHERE p.campaign_id = c.id) AS posts FROM social_campaigns c WHERE c.owner_id = ? ORDER BY c.created_at DESC", ownerId)
      .map((c) => ({ id: c.id, name: c.name, goal: c.goal, color: c.color, startsAt: c.starts_at, endsAt: c.ends_at, posts: c.posts })),
    save(ownerId: string, input: { id?: string; name?: unknown; goal?: unknown; color?: unknown; startsAt?: unknown; endsAt?: unknown }) {
      const name = str(input.name, 120, "Name").trim();
      if (!name) throw new SocialError(400, "A campaign needs a name.");
      const goal = str(input.goal, 1000, "Goal"), color = COLORS.includes(String(input.color)) ? String(input.color) : "lavender";
      const at = (v: unknown) => (typeof v === "string" && v ? Date.parse(v) : typeof v === "number" ? v : null) || null;
      if (input.id) {
        if (!run("UPDATE social_campaigns SET name = ?, goal = ?, color = ?, starts_at = ?, ends_at = ?, updated_at = ? WHERE owner_id = ? AND id = ?", name, goal, color, at(input.startsAt), at(input.endsAt), now(), ownerId, input.id).changes) throw new SocialError(404, "Campaign not found.");
        return input.id;
      }
      const id = "sc_" + randomUUID().replace(/-/g, "").slice(0, 20);
      run("INSERT INTO social_campaigns (id, owner_id, name, goal, color, starts_at, ends_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)", id, ownerId, name, goal, color, at(input.startsAt), at(input.endsAt), now(), now());
      audit(ownerId, "user", "campaign.create", id, name);
      return id;
    },
    remove(ownerId: string, id: string) { if (!run("DELETE FROM social_campaigns WHERE owner_id = ? AND id = ?", ownerId, id).changes) throw new SocialError(404, "Campaign not found."); },
  };

  // ── Publisher's side (social-publisher.ts) ─────────────────────────────────────────────────────────────────────
  const pub = {
    /** Deliveries to work on now: due, or left « publishing » by a server that stopped (lease expired). */
    due: (t = now(), limit = 20) => all<DeliveryRow>("SELECT * FROM social_deliveries WHERE (status = 'scheduled' AND next_try_at <= ?) OR (status = 'publishing' AND lease_until < ?) ORDER BY next_try_at LIMIT ?", t, t, limit),
    /** Takes a delivery for this worker; false if someone else did (or it changed). */
    claim(d: DeliveryRow, leaseMs: number): boolean {
      const t = now();
      const changes = d.status === "publishing"
        ? run("UPDATE social_deliveries SET lease_until = ?, reconcile = 1 WHERE post_id = ? AND account_id = ? AND status = 'publishing' AND lease_until = ?", t + leaseMs, d.post_id, d.account_id, d.lease_until).changes
        : run("UPDATE social_deliveries SET status = 'publishing', lease_until = ? WHERE post_id = ? AND account_id = ? AND status = 'scheduled' AND next_try_at = ?", t + leaseMs, d.post_id, d.account_id, d.next_try_at).changes;
      return Number(changes) === 1;
    },
    delivery: (postId: string, accountId: string) => get<DeliveryRow>("SELECT * FROM social_deliveries WHERE post_id = ? AND account_id = ?", postId, accountId),
    post: (ownerId: string, id: string) => postRow(ownerId, id),
    payload: (p: PostRow, d: DeliveryRow) => payloadOf(p, d),
    hash: (p: PostRow, d: DeliveryRow) => contentHash(p, d),
    issues: (p: PostRow, d: DeliveryRow) => issuesOf(p.owner_id, p, d),
    /** The approval this delivery may be published under, checked against the current hash and time. */
    approval(p: PostRow, d: DeliveryRow) {
      return get<{ id: string; decided_by: string }>("SELECT id, decided_by FROM social_approvals WHERE owner_id = ? AND post_id = ? AND account_id = ? AND status = 'approved' AND content_hash = ? AND scheduled_at = ? ORDER BY decided_at DESC LIMIT 1",
        p.owner_id, p.id, d.account_id, contentHash(p, d), p.scheduled_at ?? -1);
    },
    /** Stop before any further provider call: a new approval is required; preserve ambiguous history. */
    block(d: DeliveryRow, reason: string, ambiguous: boolean) {
      return tx(() => {
        const current = get<DeliveryRow>("SELECT * FROM social_deliveries WHERE owner_id=? AND post_id=? AND account_id=?", d.owner_id, d.post_id, d.account_id);
        if (!current || current.status !== "publishing" || current.lease_until !== d.lease_until) return "busy";
        const status = ambiguous ? "needs_check" : "draft";
        run("UPDATE social_approvals SET status='revoked', decided_at=?, note=? WHERE owner_id=? AND post_id=? AND account_id=? AND status IN ('pending','approved')", now(), reason, d.owner_id, d.post_id, d.account_id);
        run("UPDATE social_deliveries SET status=?, last_error=?, next_try_at=NULL, lease_until=NULL WHERE owner_id=? AND post_id=? AND account_id=? AND status='publishing'", status, reason, d.owner_id, d.post_id, d.account_id);
        audit(d.owner_id, "publisher", "publish.blocked", `${d.post_id}/${d.account_id}`, reason);
        return status;
      });
    },
    attemptStart(d: DeliveryRow, at = now()): number {
      return Number(run("INSERT INTO social_attempts (owner_id, post_id, account_id, idem_key, started_at) VALUES (?,?,?,?,?)", d.owner_id, d.post_id, d.account_id, d.idem_key, at).lastInsertRowid);
    },
    attemptEnd(id: number, outcome: "ok" | "error" | "ambiguous" | "reconciled" | "deferred", extra: { http?: number; externalId?: string; error?: string } = {}) {
      run("UPDATE social_attempts SET finished_at = ?, outcome = ?, http_status = ?, external_id = ?, error = ? WHERE id = ?", now(), outcome, extra.http ?? null, extra.externalId ?? null, extra.error?.slice(0, 500) ?? null, id);
    },
    attempts: (ownerId: string, postId: string, accountId: string) => all<{ id: number; started_at: number; finished_at: number | null; outcome: string; http_status: number | null; external_id: string | null; error: string | null }>("SELECT id, started_at, finished_at, outcome, http_status, external_id, error FROM social_attempts WHERE owner_id = ? AND post_id = ? AND account_id = ? ORDER BY id", ownerId, postId, accountId),
    sentRecently: (accountId: string, since: number) => get<{ n: number; last: number | null }>("SELECT COUNT(*) AS n, MAX(started_at) AS last FROM social_attempts WHERE account_id = ? AND started_at >= ? AND outcome IN ('ok','ambiguous','pending','reconciled')", accountId, since)!,
    firstTry: (d: DeliveryRow) => get<{ t: number | null }>("SELECT MIN(started_at) AS t FROM social_attempts WHERE idem_key = ?", d.idem_key)?.t ?? null,
    set(d: DeliveryRow, f: Partial<Pick<DeliveryRow, "status" | "external_id" | "external_url" | "remote_status" | "next_try_at" | "lease_until" | "last_error" | "published_at" | "verified_at" | "reconcile" | "attempts">>) {
      const keys = Object.keys(f) as (keyof typeof f)[];
      if (!keys.length) return;
      run(`UPDATE social_deliveries SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE post_id = ? AND account_id = ?`, ...keys.map((k) => (f[k] ?? null) as string | number | null), d.post_id, d.account_id);
    },
    toVerify: (t = now()) => all<DeliveryRow>("SELECT * FROM social_deliveries WHERE status = 'published' AND remote_status IN ('processing','scheduled') AND (verified_at IS NULL OR verified_at < ?) LIMIT 20", t - 120_000),
    audit,
  };

  const metrics = {
    save(ownerId: string, postId: string, accountId: string, m: Record<string, number>) {
      run("INSERT INTO social_metrics (post_id, account_id, owner_id, fetched_at, json) VALUES (?,?,?,?,?) ON CONFLICT(post_id, account_id) DO UPDATE SET fetched_at = excluded.fetched_at, json = excluded.json", postId, accountId, ownerId, now(), JSON.stringify(m));
    },
    fetchedAt: (ownerId: string, postId: string, accountId: string) => get<{ fetched_at: number }>("SELECT fetched_at FROM social_metrics WHERE owner_id = ? AND post_id = ? AND account_id = ?", ownerId, postId, accountId)?.fetched_at ?? 0,
  };

  const auditLog = (ownerId: string, limit = 200) => all<{ id: number; at: number; actor: string; action: string; target: string; detail: string }>("SELECT id, at, actor, action, target, detail FROM social_audit WHERE owner_id = ? ORDER BY id DESC LIMIT ?", ownerId, limit);

  /** Counts for the stat cards (Programmées / À valider / Comptes / Publiées cette semaine). */
  function stats(ownerId: string, weekStart: number) {
    const n = (sql: string, ...a: (string | number)[]) => get<{ n: number }>(sql, ...a)!.n;
    return {
      scheduled: n("SELECT COUNT(DISTINCT post_id) AS n FROM social_deliveries WHERE owner_id = ? AND status = 'scheduled'", ownerId),
      awaiting: n("SELECT COUNT(DISTINCT post_id) AS n FROM social_deliveries WHERE owner_id = ? AND status = 'awaiting_approval'", ownerId),
      accounts: n("SELECT COUNT(*) AS n FROM social_accounts WHERE owner_id = ? AND status = 'connected'", ownerId),
      needsReauth: n("SELECT COUNT(*) AS n FROM social_accounts WHERE owner_id = ? AND status = 'needs_reauth'", ownerId),
      publishedWeek: n("SELECT COUNT(DISTINCT post_id) AS n FROM social_deliveries WHERE owner_id = ? AND status = 'published' AND remote_status = 'published' AND COALESCE(verified_at, published_at) >= ?", ownerId, weekStart),
      failed: n("SELECT COUNT(*) AS n FROM social_deliveries WHERE owner_id = ? AND status IN ('failed','needs_check')", ownerId),
    };
  }

  // Networks removed from the product (Postiz, 16 Dec 2026: Social Studio publishes only through each network's own API).
  // An account left from before is disconnected once, like a manual disconnect: credentials erased, pending posts cancelled.
  for (const r of all<{ id: string; owner_id: string }>("SELECT id, owner_id FROM social_accounts WHERE network IN ('postiz') AND status != 'revoked'")) {
    accounts.revoke(r.owner_id, r.id, "system: network removed from Sklubot");
  }

  return { apps, accounts, oauth, media, posts, campaigns, pub, metrics, audit, auditLog, stats, setPublicUrl, mediaRefs, mediaUrl: (m: MediaRow) => publicUrl(m) };
}
export type SocialStore = ReturnType<typeof createSocialStore>;
