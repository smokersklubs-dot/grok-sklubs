import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { sealValue, unsealValue } from "./datakey.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { now, randomToken, setUnsealer, sha256, users, type UserRecord } from "./store.js";

export const SESSION_COOKIE = "sklubot_session";
const SESSION_MS = 30 * 24 * 3600 * 1000;

/**
 * Password policy for every place a password is chosen (sign-up, change, reset, Google set-password):
 * 12 characters at least, not one of the passwords everybody tries first, and not built from the account's
 * own e-mail name or the product name. Existing shorter passwords keep working at sign-in — the policy
 * only applies when a password is set. The English sentences are dictionary keys (lang/, errorsi18n.ts).
 */
export const MIN_PASSWORD = 12;
const COMMON_PASSWORDS = new Set([
  "password123", "password1234", "password12345", "motdepasse", "motdepasse1", "motdepasse12", "motdepasse123",
  "123456789012", "123456789123", "qwertyuiop12", "azertyuiop12", "qwerty123456", "azerty123456",
  "letmein12345", "welcome12345", "bienvenue123", "iloveyou1234", "admin1234567", "changeme1234",
  "sklubot12345", "soleil123456", "football1234", "baseball1234", "dragon123456", "monkey123456",
]);
export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD || password.length > 1024) return "Choose a password of at least 12 characters.";
  const folded = password.toLowerCase();
  if (COMMON_PASSWORDS.has(folded) || /^(.)\1+$/.test(folded)) return "That password is too common. Choose a less predictable one.";
  const local = (email ?? "").split("@")[0]?.toLowerCase() ?? "";
  if ((local.length >= 4 && folded.includes(local)) || folded.includes("sklubot") || folded.includes("ollobu"))
    return "Your password must not contain your email address or the product name.";
  return null;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${scryptSync(password, salt, 64).toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = scryptSync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(expected, actual);
}

/**
 * Load fix 5 (docs/CAPACITE.md): the same scrypt (same defaults, 64-byte key, 16-byte salt, same stored form) run on
 * libuv's thread pool instead of the main thread: `crypto.scrypt(password, salt, keylen, callback)`,
 * https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback. The sync forms above stay for
 * scripts and tests; every request path uses these.
 */
const scryptAsync = (password: string, salt: Buffer, keylen: number) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, keylen, (err, key) => (err ? reject(err) : resolve(key))));
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await scryptAsync(password, salt, 64)).toString("base64")}`;
}
export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  return timingSafeEqual(expected, await scryptAsync(password, Buffer.from(salt, "base64"), expected.length));
}

/** Only a hash of the session token is stored, so a database leak does not hand out live sessions. */
export function createSession(userId: string): { token: string; maxAgeSec: number } {
  const token = randomToken(32);
  q.run("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", sha256(token), userId, now(), now() + SESSION_MS);
  return { token, maxAgeSec: SESSION_MS / 1000 };
}

export function userForToken(token: string | undefined): UserRecord | null {
  if (!token) return null;
  const s = q.get<{ user_id: string; expires_at: number }>("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?", sha256(token));
  if (!s || s.expires_at < now()) return null;
  return users.byId(s.user_id);
}

/** How long an open stream (live events, live screen) may go on before the session it was opened with is checked again. */
export const STREAM_RECHECK = { ms: 10_000 };
/** `check`, asked at most every STREAM_RECHECK.ms (or at once with `now`); a stream refused once stays refused. */
export function streamGuard(check: () => boolean): (now?: boolean) => boolean {
  let ok = true, at = Date.now();
  return (now = false) => {
    if (ok && (now || Date.now() - at >= STREAM_RECHECK.ms)) { at = Date.now(); ok = check(); }
    return ok;
  };
}

/**
 * Session rotation: a session token older than a day is replaced on the next ordinary request, so a copied
 * cookie ages out instead of living its full 30 days. The old token keeps a two-minute grace (requests and
 * streams already in flight finish; the browser's next request carries the new cookie). Returns the new
 * session to put in the cookie, or null when no rotation is due. Never called for streams: their guard
 * rechecks the token they opened with (streamGuard), and the grace covers their reconnect.
 */
export const SESSION_ROTATE_MS = 24 * 3600 * 1000;
const SESSION_GRACE_MS = 2 * 60 * 1000;
export function rotateSessionIfOld(token: string | undefined, at = now()): { token: string; maxAgeSec: number } | null {
  if (!token) return null;
  const s = q.get<{ user_id: string; created_at: number; expires_at: number }>(
    "SELECT user_id, created_at, expires_at FROM sessions WHERE token_hash = ?", sha256(token));
  if (!s || s.expires_at < at || at - s.created_at < SESSION_ROTATE_MS) return null;
  const fresh = createSession(s.user_id);
  // Only shorten the old session, never lengthen it; a concurrent rotation of the same token stays harmless.
  q.run("UPDATE sessions SET expires_at = MIN(expires_at, ?) WHERE token_hash = ?", at + SESSION_GRACE_MS, sha256(token));
  return fresh;
}

/** The routes.ts auth middleware's rotation step: streams are left alone (their guard rechecks the
 *  opening token; the reconnect carries the new cookie). */
export function maybeRotateSessionCookie(c: Context): void {
  if (c.req.method !== "GET" || c.req.path.endsWith("/events")) return;
  const fresh = rotateSessionIfOld(getCookie(c, SESSION_COOKIE));
  if (fresh) setCookie(c, SESSION_COOKIE, fresh.token,
    { httpOnly: true, sameSite: "Lax", path: "/", maxAge: fresh.maxAgeSec, secure: config.publicUrl.startsWith("https://") });
}

export function dropSession(token: string | undefined) {
  if (token) q.run("DELETE FROM sessions WHERE token_hash = ?", sha256(token));
}

/** Tolerant: a malformed value (e.g. "a=%") is kept as it is instead of throwing. */
export function parseCookies(header: string | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const raw = part.slice(eq + 1).trim();
    let value = raw;
    try { value = decodeURIComponent(raw); } catch { /* keep the raw value */ }
    out[part.slice(0, eq).trim()] = value;
  }
  return out;
}

/**
 * Whether a request's Origin header is one of our own pages. No Origin (same-origin GETs, non-browser
 * clients) is fine; anything that is not a parsable URL of this host — "null" included — is not.
 */
export function originAllowed(origin: string | undefined | null, host: string | undefined | null): boolean {
  if (!origin) return true;
  if (origin === config.publicUrl) return true;
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

export const signupOpen = () => config.openSignup || users.count() === 0;

/** The first account needs the setup code printed by the installer (when one is configured). */
export const setupCodeRequired = () => !!config.setupCode && users.count() === 0;
const normaliseCode = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");
/** Constant-time comparison of the setup code (spaces, dashes and case do not matter). */
export function setupCodeMatches(given: string): boolean {
  const a = createHash("sha256").update(normaliseCode(given)).digest();
  const b = createHash("sha256").update(normaliseCode(config.setupCode)).digest();
  return !!config.setupCode && timingSafeEqual(a, b);
}

// Secrets are encrypted at rest (AES-256-GCM) with the data key: DATA_KEYS / DATA_KEY, else a key derived from
// SESSION_SECRET (datakey.ts: keyring, versioned envelope, values sealed by older versions still open).
export const seal = (plain: string): string => sealValue(plain);
/** null when the value cannot be opened (key missing or wrong, damaged value): never throws. */
export const unseal = (sealed: string): string | null => unsealValue(sealed);

// The store checks chat rows against vault values; it needs to open them.
setUnsealer(unseal);
