import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { originAllowed, SESSION_COOKIE } from "./auth.js";
import { config } from "./config.js";
import { db, q } from "./db.js";
import { pickLocale, tr } from "./i18n.js";
import { qrSvg } from "./qrcodegen.js";
import { fail } from "./routeinput.js";
import { audit, now, randomToken, sha256, users, type UserRecord } from "./store.js";
import { onSessionOpened, openSession } from "./twofactor.js";
import { deviceFamily, familyText } from "./newdevice.js";

/**
 * « Connecter mon téléphone » — the phone signs in by scanning a QR code shown by a browser that is already signed in.
 *
 * The QR code holds a deep link for the Sklubot app: sklubot://sign-in?server=<this server's address>&code=<code>. Never
 * the password, never a session: the code is random (24 bytes), works ONCE, for 2 minutes, and only its SHA-256 is kept.
 * Making a new code cancels the account's previous unused one. At most 5 codes per account per 10 minutes, and the
 * public exchange (POST /auth/qr-sign-in) is limited per address like the password sign-in. The app asks « Se connecter à
 * <adresse> ? » before using the code (a QR code from someone else cannot sign it in silently to their server).
 *
 * The exchange opens an ordinary session (twofactor.ts openSession, via "QR code"): the new-device alert (newdevice.ts)
 * runs as for every sign-in. The browser showing the code already passed the account's sign-in, two-factor included, so
 * no second step is asked again. Every phone signed in this way is listed (GET /account/qr-sign-in) and can be signed out
 * from the browser (DELETE /account/qr-sign-ins/:qrId), which ends its session at once.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS qr_sign_ins (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, session_hash TEXT, family TEXT NOT NULL DEFAULT '', ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS qr_sign_ins_user ON qr_sign_ins(user_id, created_at);`);

export const QR_MS = 2 * 60_000;
export const CODES_PER_10_MIN = 5;
const CODE_RE = /^[A-Za-z0-9_-]{32}$/;
const KEEP = 30;

export const signInLink = (code: string) => `sklubot://sign-in?server=${encodeURIComponent(config.publicUrl)}&code=${code}`;

/** A new code for the signed-in account (the previous unused one stops working). */
export function makeQrCode(user: UserRecord): { code: string; link: string; svg: string; server: string; expiresAt: number } {
  const t = now();
  const recent = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM qr_sign_ins WHERE user_id = ? AND created_at > ?", user.id, t - 10 * 60_000)!.n;
  if (recent >= CODES_PER_10_MIN) fail(429, tr(user.locale, "Too many attempts. Wait a few minutes and try again."));
  q.run("UPDATE qr_sign_ins SET expires_at = ? WHERE user_id = ? AND used_at IS NULL AND expires_at > ?", t, user.id, t);
  const code = randomToken(24);
  q.run("INSERT INTO qr_sign_ins (id, user_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", `qr_${randomToken(9)}`, user.id, sha256(`qr:${code}`), t, t + QR_MS);
  q.run("DELETE FROM qr_sign_ins WHERE user_id = ? AND id NOT IN (SELECT id FROM qr_sign_ins WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)", user.id, user.id, KEEP);
  audit(user.id, "account", "QR code made to sign in a phone (valid 2 minutes, works once)");
  const link = signInLink(code);
  return { code, link, svg: qrSvg(link), server: config.publicUrl, expiresAt: t + QR_MS };
}

/** Uses a code up (once, before it expires): the sign-in row and the account it was made for, or null. */
export function redeemQrCode(code: unknown, family: string): { id: string; userId: string } | null {
  if (typeof code !== "string" || !CODE_RE.test(code)) return null;
  const t = now();
  return q.tx(() => {
    const r = q.get<{ id: string; user_id: string }>("SELECT id, user_id FROM qr_sign_ins WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?", sha256(`qr:${code}`), t);
    if (!r) return null;
    q.run("UPDATE qr_sign_ins SET used_at = ?, family = ? WHERE id = ?", t, family, r.id);
    return { id: r.id, userId: r.user_id };
  });
}
/** The sign-in row whose session is being opened right now (openSession is synchronous): its session's hash is kept. */
let opening: string | null = null;
onSessionOpened((e) => { if (opening && e.via === "QR code") q.run("UPDATE qr_sign_ins SET session_hash = ? WHERE id = ?", e.tokenHash, opening); });

export interface QrDeviceView { id: string; at: number; family: string; active: boolean; current: boolean }
export function qrDevices(userId: string, currentToken: string | undefined, locale: UserRecord["locale"]): QrDeviceView[] {
  const mine = sha256(currentToken ?? "");
  return q.all<{ id: string; used_at: number; family: string; session_hash: string | null; active: number }>(
    "SELECT r.id, r.used_at, r.family, r.session_hash, EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = r.session_hash AND s.expires_at > ?) AS active FROM qr_sign_ins r WHERE r.user_id = ? AND r.used_at IS NOT NULL ORDER BY r.used_at DESC LIMIT 20",
    now(), userId,
  ).map((r) => ({ id: r.id, at: r.used_at, family: familyText(locale, r.family), active: !!r.active, current: r.session_hash === mine }));
}

export interface QrDeps { throttle(key: string, limit?: number): void; clientIp(c: Context): string; publicUser(u: UserRecord): unknown }

export function registerQrSignInPublic(api: Hono<any>, deps: QrDeps) {
  api.post("/auth/qr-sign-in", async (c) => {
    const b = await c.req.json().catch(() => ({})) as { code?: unknown };
    const locale = pickLocale(undefined, c.req.header("accept-language"));
    // The app sends no Origin; a browser page of another site does, and is refused.
    if (!originAllowed(c.req.header("origin"), c.req.header("host"))) return c.json({ error: tr(locale, "Cross-site request refused.") }, 403);
    try { deps.throttle(`qr:${deps.clientIp(c)}`, 10); } catch { return c.json({ error: tr(locale, "Too many attempts. Wait a few minutes and try again.") }, 429); }
    const family = deviceFamily(c.req.header("user-agent"));
    const got = redeemQrCode(b.code, family);
    const user = got ? users.byId(got.userId) : null;
    if (!got || !user) return c.json({ error: tr(locale, "This QR code has expired or was already used. Show a new one in Sklubot (Settings → Security).") }, 410);
    opening = got.id;
    try { openSession(c, user.id, "QR code"); } finally { opening = null; }
    audit(user.id, "account", `A phone signed in with a QR code (${familyText("en", family)})`);
    return c.json({ user: deps.publicUser(user) });
  });
}

export function registerQrSignInPrivate(api: Hono<any>) {
  const userOf = (c: Context) => c.get("user") as UserRecord;
  api.post("/account/qr-sign-in", (c) => c.json(makeQrCode(userOf(c))));
  api.get("/account/qr-sign-in", (c) => c.json({ devices: qrDevices(userOf(c).id, getCookie(c, SESSION_COOKIE), userOf(c).locale) }));
  api.delete("/account/qr-sign-ins/:qrId", (c) => {
    const user = userOf(c);
    const r = q.get<{ id: string; session_hash: string | null }>("SELECT id, session_hash FROM qr_sign_ins WHERE id = ? AND user_id = ? AND used_at IS NOT NULL", c.req.param("qrId") ?? "", user.id);
    if (!r) fail(404, tr(user.locale, "That phone does not exist."));
    if (r!.session_hash === sha256(getCookie(c, SESSION_COOKIE) ?? "")) fail(409, tr(user.locale, "This is the device you are using now."));
    q.tx(() => {
      if (r!.session_hash) q.run("DELETE FROM sessions WHERE token_hash = ? AND user_id = ?", r!.session_hash, user.id);
      q.run("UPDATE qr_sign_ins SET ended_at = ? WHERE id = ?", now(), r!.id);
    });
    audit(user.id, "account", "A phone signed in with a QR code was signed out");
    return c.json({ ok: true, devices: qrDevices(user.id, getCookie(c, SESSION_COOKIE), user.locale) });
  });
}
