import type { DatabaseSync } from "node:sqlite";

/**
 * Migration 52 — telephony (docs/TELEPHONIE.md, server/src/telephony/). Additive only: new tables, nothing else changes.
 * The per-bot configuration of the telephony channels (the Twilio number and account for SMS and calls, the WhatsApp
 * Business Cloud API account) is NOT here: it lives in `bot_channels` like every other channel (channelstore.ts, kinds
 * "twilio" and "whatsapp_cloud", secrets sealed). What is here is account-wide or a log:
 *
 * - phone_rules: one JSON row per account — hours, caps, monthly spend cap, recording, the owner's own number.
 * - phone_dnc: the owner's do-not-call list.
 * - phone_optouts: who replied STOP, per channel ('sms' | 'whatsapp_cloud'); honoured for every bot of the account.
 * - phone_log: every call and message in or out, with its status and estimated cost (the caps count it).
 * - approval_calls: an approval answered on the phone — one-time token (only its hash), bound to the call it was made for.
 * - whatsapp_cloud_windows: when each person last wrote to a bot's WhatsApp Business number (Meta's 24-hour window).
 */
export function telephony(db: DatabaseSync): void {
  db.exec(`
  CREATE TABLE IF NOT EXISTS phone_rules (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, rules TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS phone_dnc (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, number TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, PRIMARY KEY (user_id, number));
  CREATE TABLE IF NOT EXISTS phone_optouts (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel TEXT NOT NULL, number TEXT NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY (user_id, channel, number));
  CREATE TABLE IF NOT EXISTS phone_log (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, bot_id TEXT, channel TEXT NOT NULL, direction TEXT NOT NULL,
    kind TEXT NOT NULL, peer TEXT NOT NULL, line TEXT NOT NULL DEFAULT '', purpose TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
    provider_sid TEXT, call_id TEXT, summary TEXT NOT NULL DEFAULT '', duration_s INTEGER NOT NULL DEFAULT 0, cost_cents INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, ended_at INTEGER);
  CREATE INDEX IF NOT EXISTS phone_log_user ON phone_log (user_id, created_at);
  CREATE INDEX IF NOT EXISTS phone_log_sid ON phone_log (provider_sid);
  CREATE TABLE IF NOT EXISTS approval_calls (
    id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, approval_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    call_sid TEXT, status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
  CREATE TABLE IF NOT EXISTS whatsapp_cloud_windows (bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, wa_id TEXT NOT NULL,
    last_in_at INTEGER NOT NULL, PRIMARY KEY (bot_id, wa_id));`);
}
