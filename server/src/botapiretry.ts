import { q } from "./db.js";
import { now } from "./store.js";

/**
 * Bot API: a retry key (spec docs/cleanroom/11-openbot.md, OBT-157). A program that is not sure its request arrived sends
 * it again with the same `Idempotency-Key` header: within RETRY_KEEP_MS the bot does not get the message a second time,
 * the program gets the first answer back, marked `replayed`. Kept per API key (a key never sees another key's answers)
 * and per route. The same retry key with a different body is a mistake of the program: refused, nothing is sent.
 */
export const RETRY_KEEP_MS = 24 * 3600_000;
/** 1 to 128 visible ASCII characters (a UUID, a job id…). */
const VALID = /^[\x21-\x7e]{1,128}$/;

q.run(`CREATE TABLE IF NOT EXISTS botapi_retry (
  key_id TEXT NOT NULL, route TEXT NOT NULL, retry_key TEXT NOT NULL, body_hash TEXT NOT NULL, response TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (key_id, route, retry_key))`);

export type RetryLookup = { state: "none" } | { state: "invalid" } | { state: "fresh"; retryKey: string } | { state: "mismatch" } | { state: "replay"; response: Record<string, unknown> };

/** What a request's retry key means: absent, malformed, new, already answered (same body), or reused for another body. */
export function lookupRetry(keyId: string, route: string, header: string | undefined | null, bodyHash: string, at = now()): RetryLookup {
  if (header === undefined || header === null || header === "") return { state: "none" };
  if (!VALID.test(header)) return { state: "invalid" };
  const row = q.get<{ body_hash: string; response: string; at: number }>("SELECT body_hash, response, at FROM botapi_retry WHERE key_id = ? AND route = ? AND retry_key = ?", keyId, route, header);
  if (!row || at - row.at >= RETRY_KEEP_MS) return { state: "fresh", retryKey: header };
  if (row.body_hash !== bodyHash) return { state: "mismatch" };
  try { return { state: "replay", response: JSON.parse(row.response) as Record<string, unknown> }; } catch { return { state: "fresh", retryKey: header }; }
}

/** Keeps the answer of a request that went through, and drops what is older than a day. */
export function keepRetry(keyId: string, route: string, retryKey: string, bodyHash: string, response: Record<string, unknown>, at = now()) {
  q.run("INSERT OR REPLACE INTO botapi_retry (key_id, route, retry_key, body_hash, response, at) VALUES (?, ?, ?, ?, ?, ?)", keyId, route, retryKey, bodyHash, JSON.stringify(response), at);
  q.run("DELETE FROM botapi_retry WHERE at < ?", at - RETRY_KEEP_MS);
}
