import type { DatabaseSync } from "node:sqlite";

/**
 * Social Studio (social-store.ts, docs/SOCIAL-RESEAUX.md): connected accounts, the owner's developer-app keys per
 * network, posts and their per-account deliveries, approvals bound to an exact content hash, every publish attempt,
 * campaigns, media chosen from the library, metrics and an audit log. Everything is owner-scoped and removed with the
 * account. Secrets only in *_enc columns (sealed with the data key, rotated by rotatekey.ts like every other *_enc).
 * Only new tables: nothing existing is read or changed. (The SM01 drafts table stays where social-draft-store.ts makes it.)
 */
export function socialStudio(db: DatabaseSync) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS social_apps (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network TEXT NOT NULL,
    keys_enc TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, network)
  );
  CREATE TABLE IF NOT EXISTS social_accounts (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network TEXT NOT NULL,
    external_id TEXT NOT NULL,
    handle TEXT NOT NULL,
    display_name TEXT NOT NULL,
    creds_enc TEXT NOT NULL,
    scopes TEXT NOT NULL DEFAULT '[]',
    meta TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reauth', 'revoked')),
    last_error TEXT,
    expires_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (owner_id, network, external_id)
  );
  CREATE INDEX IF NOT EXISTS social_accounts_owner ON social_accounts(owner_id);
  CREATE TABLE IF NOT EXISTS social_oauth_pending (
    state_hash TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network TEXT NOT NULL,
    verifier_enc TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS social_campaigns (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'lavender',
    starts_at INTEGER, ends_at INTEGER,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS social_posts (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    campaign_id TEXT REFERENCES social_campaigns(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    first_comment TEXT NOT NULL DEFAULT '',
    media TEXT NOT NULL DEFAULT '[]',
    scheduled_at INTEGER,
    created_by TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS social_posts_owner ON social_posts(owner_id, scheduled_at);
  CREATE TABLE IF NOT EXISTS social_deliveries (
    post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT '{}',
    content_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_approval', 'scheduled', 'publishing', 'published', 'failed', 'needs_check', 'cancelled')),
    idem_key TEXT NOT NULL,
    reconcile INTEGER NOT NULL DEFAULT 0,
    external_id TEXT, external_url TEXT,
    remote_status TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_try_at INTEGER, lease_until INTEGER,
    last_error TEXT,
    published_at INTEGER, verified_at INTEGER,
    PRIMARY KEY (post_id, account_id),
    UNIQUE (idem_key)
  );
  CREATE INDEX IF NOT EXISTS social_deliveries_due ON social_deliveries(status, next_try_at);
  CREATE INDEX IF NOT EXISTS social_deliveries_owner ON social_deliveries(owner_id);
  CREATE TABLE IF NOT EXISTS social_approvals (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    scheduled_at INTEGER NOT NULL,
    requested_by TEXT NOT NULL,
    requested_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
    decided_by TEXT, decided_at INTEGER, note TEXT
  );
  CREATE INDEX IF NOT EXISTS social_approvals_post ON social_approvals(post_id, account_id, status);
  CREATE TABLE IF NOT EXISTS social_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL,
    post_id TEXT NOT NULL, account_id TEXT NOT NULL, idem_key TEXT NOT NULL,
    started_at INTEGER NOT NULL, finished_at INTEGER,
    outcome TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'ok', 'error', 'ambiguous', 'reconciled', 'deferred')),
    http_status INTEGER, external_id TEXT, error TEXT
  );
  CREATE INDEX IF NOT EXISTS social_attempts_acct ON social_attempts(account_id, started_at);
  CREATE TABLE IF NOT EXISTS social_metrics (
    post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    json TEXT NOT NULL,
    PRIMARY KEY (post_id, account_id)
  );
  CREATE TABLE IF NOT EXISTS social_media (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('library', 'url')),
    ref TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    bytes INTEGER,
    token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS social_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS social_audit_owner ON social_audit(owner_id, at);`);
}
