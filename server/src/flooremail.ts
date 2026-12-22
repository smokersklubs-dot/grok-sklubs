import { randomInt, timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import { mailConfigured, sendSystemMail } from "./accountmail.js";
import { db, q } from "./db.js";
import { tr } from "./i18n.js";
import { fail } from "./routeinput.js";
import { securitySettings } from "./securitysettings.js";
import { audit, now, sha256, users, type UserRecord } from "./store.js";
import { twoFactorOn } from "./twofactor.js";
import { hasPasskey } from "./passkeys.js";

/**
 * « Code par e-mail » — a third way to prove it is really the owner before a floor approval (floorapproval.ts), next to the
 * two-factor app (TOTP) and the passkey. Off by default; each account turns it on itself (Settings → Security). It needs
 * the server to send e-mails and the account's address to be confirmed. Weaker than the two others (whoever reads the
 * mailbox can approve), so it is opt-in and the page says so.
 *
 * A code is 6 digits, made for ONE purpose ("floor:<approval id>", "floor-off" or "floor-link"), valid 10 minutes, at most 5 tries,
 * used once; only its SHA-256 is kept. At most 3 codes per account per 10 minutes. Sent by the approver, on demand, to
 * the approver's own address. The answer carries it as "em:123456" in place of a TOTP code or a "pk:…" passkey proof.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS floor_email (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, set_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS floor_email_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL, PRIMARY KEY (user_id, purpose)
);`);

export const CODE_MS = 10 * 60_000;
export const MAX_TRIES = 5;
export const SENDS_PER_10_MIN = 3;
const PURPOSE = /^floor(-off|-link|:[A-Za-z0-9_-]{1,80})$/;

type Mailer = (to: string, subject: string, text: string) => Promise<void>;
let mailer: Mailer = sendSystemMail;
let mailReady: () => boolean = mailConfigured;
/** Tests: catch the mails instead of sending them. */
export function setFloorMailer(fn: Mailer | null, ready?: () => boolean) { mailer = fn ?? sendSystemMail; mailReady = ready ?? (fn ? () => true : mailConfigured); }

const confirmed = (userId: string) => q.get<{ p: number }>("SELECT email_verify_pending AS p FROM users WHERE id = ?", userId)?.p !== 1;
/** Whether the account chose e-mail codes and they can work now (the server sends mail, the address is confirmed). */
export const emailFloorOn = (userId: string) => !!q.get("SELECT 1 FROM floor_email WHERE user_id = ?", userId) && mailReady() && confirmed(userId);
export const emailFloorChosen = (userId: string) => !!q.get("SELECT 1 FROM floor_email WHERE user_id = ?", userId);

/** Uses up the code made for `purpose` if `code` (6 digits, spaces allowed) is it. */
export function consumeEmailCode(userId: string, purpose: string, code: string): boolean {
  const digits = String(code).replace(/\s+/g, "");
  if (!/^\d{6}$/.test(digits)) return false;
  const row = q.get<{ code_hash: string; expires_at: number; tries: number }>("SELECT code_hash, expires_at, tries FROM floor_email_codes WHERE user_id = ? AND purpose = ?", userId, purpose);
  if (!row || row.expires_at < now() || row.tries >= MAX_TRIES) return false;
  const a = Buffer.from(sha256(`floor-email:${userId}:${purpose}:${digits}`)), b = Buffer.from(row.code_hash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) { q.run("UPDATE floor_email_codes SET tries = tries + 1 WHERE user_id = ? AND purpose = ?", userId, purpose); return false; }
  q.run("DELETE FROM floor_email_codes WHERE user_id = ? AND purpose = ?", userId, purpose);
  return true;
}

/** When the codes of each account were sent (the limit counts sends, used or not). */
const sends = new Map<string, number[]>();
/** Makes and mails a code for `purpose` to the account's own address. Returns when it expires. */
export async function sendEmailCode(user: UserRecord, purpose: string): Promise<number> {
  if (!PURPOSE.test(purpose)) fail(400, "purpose must be floor-off, floor-link or floor:<approval id>.");
  const L = (en: string) => tr(user.locale, en);
  if (!emailFloorOn(user.id)) fail(409, L("E-mail codes are not on for this account (Settings → Security), or this server cannot send e-mails."));
  const t = now();
  const recent = (sends.get(user.id) ?? []).filter((at) => at > t - 10 * 60_000);
  if (recent.length >= SENDS_PER_10_MIN) fail(429, L("Too many attempts. Wait a few minutes and try again."));
  recent.push(t); sends.set(user.id, recent);
  if (sends.size > 10_000) sends.clear();
  const digits = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expires = t + CODE_MS;
  q.run("INSERT OR REPLACE INTO floor_email_codes (user_id, purpose, code_hash, expires_at, tries, sent_at) VALUES (?, ?, ?, ?, 0, ?)", user.id, purpose, sha256(`floor-email:${user.id}:${purpose}:${digits}`), expires, t);
  const loc = user.locale;
  const what = purpose === "floor-off" ? tr(loc, "turn off the second factor before sensitive approvals") : purpose === "floor-link" ? tr(loc, "link a messaging service or a phone number to your bots") : tr(loc, "approve an action of your bot that cannot be undone");
  const text = [tr(loc, "Your Sklubot code: {code}", { code: digits }), "", tr(loc, "It is to {what}. It works once, for 10 minutes.", { what }), "", tr(loc, "If you did not ask for it, do not give it to anyone, and change your password.")].join("\n");
  await mailer(user.email, tr(loc, "Your Sklubot code: {code}", { code: digits }), text);
  audit(user.id, "account", `E-mail code sent for ${purpose === "floor-off" ? "turning off the floor second factor" : purpose === "floor-link" ? "linking a service" : "a floor approval"}`);
  return expires;
}

export function registerFloorEmailRoutes(api: Hono<any>) {
  const userOf = (c: Context) => c.get("user") as UserRecord;
  const view = (userId: string) => ({ chosen: emailFloorChosen(userId), on: emailFloorOn(userId), mail: mailReady(), confirmed: confirmed(userId) });
  api.get("/security/floor-email", (c) => c.json(view(userOf(c).id)));
  api.put("/security/floor-email", async (c) => {
    const user = userOf(c);
    const b = await c.req.json().catch(() => ({})) as { on?: unknown };
    if (typeof b.on !== "boolean") fail(400, "on must be true or false.");
    if (b.on) {
      if (!mailReady()) fail(409, tr(user.locale, "This server cannot send e-mails yet (no SMTP account)."));
      if (!confirmed(user.id)) fail(409, tr(user.locale, "Confirm your e-mail address first."));
      q.run("INSERT OR IGNORE INTO floor_email (user_id, set_at) VALUES (?, ?)", user.id, now());
    } else {
      // Never the last way to answer a floor card while the rule is on: turn the rule off first (it asks for a code).
      if (securitySettings.get(user.id).floorSecondFactor && !twoFactorOn(user.id) && !hasPasskey(user.id)) fail(409, tr(user.locale, "This is your only second factor for sensitive approvals. Turn that rule off first."));
      q.run("DELETE FROM floor_email WHERE user_id = ?", user.id);
      q.run("DELETE FROM floor_email_codes WHERE user_id = ?", user.id);
    }
    audit(user.id, "account", `E-mail codes for floor approvals ${b.on ? "on" : "off"}`);
    return c.json(view(user.id));
  });
  api.post("/security/floor-email/send", async (c) => {
    const user = users.byId(userOf(c).id)!;
    const b = await c.req.json().catch(() => ({})) as { purpose?: unknown };
    const expiresAt = await sendEmailCode(user, String(b.purpose ?? ""));
    return c.json({ ok: true, expiresAt });
  });
}
