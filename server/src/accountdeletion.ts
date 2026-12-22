import { createHmac, timingSafeEqual } from "node:crypto";
import { hostedMode } from "./hosted.js";
import type { Context, Hono } from "hono";
import { mailConfigured, mailedTo, sendSystemMail } from "./accountmail.js";
import { originAllowed, verifyPasswordAsync } from "./auth.js";
import { config } from "./config.js";
import { hasPassword } from "./googlelogin.js";
import { pickLocale } from "./lang/index.js";
import { LOCALE_LABELS, LOCALES, isLocale, type Locale } from "./clientshared/locales.js";
import { removeAccountById } from "./publicsignup.js";
import { fail } from "./routeinput.js";
import { now, users, type UserRecord } from "./store.js";
import { DELETION_TEXT } from "./accountdeletion-text.js";

/**
 * Account deletion for the store rules (docs/STORES.md, « Suppression du compte »).
 *
 * In the app and on the website (Apple 5.1.1(v)): DELETE /api/account (routes.ts) asks the password of an account that
 * has one, and the account's own e-mail address, typed again, for an account without a password (Google sign-in, e-mail
 * link): `deletionProofOk`. GET /api/account/deletion tells the app which of the two to ask.
 *
 * The public page Google Play asks for (Play Console → App content → Data safety → « Delete account URL »: a web page,
 * reachable without the app, that says how to delete the account and its data; https://support.google.com/googleplay/android-developer/answer/13327111):
 *
 *   GET  /suppression-compte (fr), /account-deletion (?l=<language>, else the browser's)   the steps and a form
 *   POST the same paths  email     always the same answer (no account enumeration); an account with that address gets a
 *                                  link valid 1 hour (when the server sends mail)
 *   GET  /account-deletion/confirm?t=…   the confirmation page (a mail scanner opening the link deletes nothing)
 *   POST /account-deletion/confirm  t    deletes the account and everything in it, as DELETE /api/account
 *
 * The link is an HMAC-SHA-256 (key derived from SESSION_SECRET) over the account id, the expiry and the account's current
 * password hash, so it stops working once used (the account is gone) or once the password changes. Rate-limited per
 * address and per IP. No script, strict CSP, like /confidentialite. Texts in every language: accountdeletion-text.ts.
 */
export const LINK_MS = 60 * 60_000;
export interface DeletionDeps { throttle(key: string, limit?: number): void; clientIp(c: Context): string }

const esc = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[ch]!));
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => v[k] ?? "");
const css = "body{font-family:system-ui,-apple-system,sans-serif;background:#f5f6f7;color:#1e2024;margin:0;padding:24px 16px;line-height:1.6}main{max-width:640px;margin:0 auto;background:#fff;border:1px solid #e0e3e7;border-radius:14px;padding:24px 28px}h1{font-size:1.5rem;margin-top:0}h2{font-size:1.1rem;margin-top:1.4em}input{font:inherit;padding:8px 10px;border:1px solid #c9cdd2;border-radius:8px;width:100%;box-sizing:border-box;margin:6px 0 10px}button{font:inherit;min-height:44px;padding:9px 16px;border:0;border-radius:8px;background:#1b2f5c;color:#fff;cursor:pointer}button.danger{background:#b3261e}.note{background:#eef4ff;padding:10px 12px;border-radius:8px}.muted{color:#5a5f67;font-size:.95rem}a{color:#2a5fa8}@media(prefers-color-scheme:dark){body{background:#131416;color:#eceef1}main{background:#1a1c1f;border-color:#2b2e32}input{background:#111;color:#eee;border-color:#3a3d42}.note{background:#1f2a3d}.muted{color:#a7adb5}a{color:#79b0ee}}";
// same-origin, not no-referrer: with that one a browser sends « Origin: null » with the forms below, which are then refused.
const HEADERS = { "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };

function page(l: Locale, body: string): string {
  const t = DELETION_TEXT[l];
  const others = LOCALES.filter((x) => x !== l).map((x) => `<a href="/account-deletion?l=${x}" lang="${x}" hreflang="${x}">${esc(LOCALE_LABELS[x])}</a>`).join(" · ");
  return `<!doctype html><html lang="${l}"${l === "ar" ? ' dir="rtl"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(t.title)} — Sklubot</title><style>${css}</style></head><body><main>${body}<p class="muted"><a href="${t.privacyPath}">${esc(t.privacy)}</a></p><p class="muted">${esc(t.languages)} — ${others}</p></main></body></html>`;
}

function steps(l: Locale, path: string, note = ""): string {
  const t = DELETION_TEXT[l];
  const action = path === "/account-deletion" ? `${path}?l=${l}` : path;
  const form = mailConfigured()
    ? `<p>${esc(t.mailLead)}</p><form method="post" action="${action}"><label>${esc(t.email)}<input type="email" name="email" required autocomplete="email" maxlength="254"></label><button type="submit">${esc(t.send)}</button></form>`
    : `<p>${esc(t.noMail)}</p>`;
  return `<h1>${esc(t.title)}</h1><p>${esc(t.lead)}</p><ol><li>${esc(t.app)}</li><li>${esc(t.web)}</li></ol>${note ? `<p class="note" role="status">${esc(note)}</p>` : ""}<h2>${esc(t.mailHead)}</h2>${form}<p class="muted">${esc(hostedMode() ? t.keptHosted : t.kept)}</p>`;
}

const key = () => createHmac("sha256", config.sessionSecret || "dev").update("sklubot account deletion v1").digest();
const mac = (userId: string, exp: number, passHash: string) => createHmac("sha256", key()).update(`${userId}|${exp}|${passHash}`).digest("base64url");
export function deletionToken(userId: string, at = now()): string | null {
  const u = users.byId(userId);
  if (!u) return null;
  const exp = at + LINK_MS;
  return `${Buffer.from(userId).toString("base64url")}.${exp}.${mac(userId, exp, u.passHash)}`;
}
/** The account a deletion link is for, or null when it is wrong, expired or out of date. */
export function deletionTarget(token: string, at = now()) {
  const [id64, expS, sig] = String(token ?? "").split(".");
  const exp = Number(expS);
  if (!id64 || !sig || !Number.isFinite(exp) || exp < at) return null;
  const userId = Buffer.from(id64, "base64url").toString("utf8");
  const u = users.byId(userId);
  if (!u) return null;
  const want = Buffer.from(mac(userId, exp, u.passHash)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? u : null;
}

/** In-app deletion for an account without a password (Google, e-mail link): the account's own address, typed again. */
export const confirmsByEmail = (u: { email: string }, typed: unknown) => typeof typed === "string" && typed.trim().toLowerCase() === u.email.trim().toLowerCase();

/** DELETE /api/account: the password of an account that has one, else its e-mail address typed again. Fails with 401. */
export async function checkDeletionProof(user: UserRecord, b: { password?: unknown; confirm?: unknown }): Promise<void> {
  if (hasPassword(user)) {
    if (!(await verifyPasswordAsync(String(b.password ?? ""), user.passHash))) fail(401, "The password is wrong.");
  } else if (!confirmsByEmail(user, b.confirm)) fail(401, "Type your account's e-mail address to confirm.");
}

export function registerAccountDeletionRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  api.get("/account/deletion", (c) => c.json({ needsPassword: hasPassword(c.get("user")) }, 200, { "cache-control": "no-store" }));
}

export function registerAccountDeletionPages(site: Hono, deps: DeletionDeps) {
  const sameOrigin = (c: Context) => originAllowed(c.req.header("origin") ?? null, c.req.header("host") ?? null);
  const lang = (c: Context): Locale => { const q = c.req.query("l"); return isLocale(q) ? q : pickLocale(undefined, c.req.header("accept-language")); };
  for (const path of ["/suppression-compte", "/account-deletion"] as const) {
    const langOf = (c: Context): Locale => (path === "/suppression-compte" ? "fr" : lang(c));
    site.get(path, (c) => { const l = langOf(c); return c.html(page(l, steps(l, path)), 200, HEADERS); });
    site.post(path, async (c) => {
      if (!sameOrigin(c)) return c.text("Forbidden", 403);
      deps.throttle(`deletion-ip:${deps.clientIp(c)}`, 10);
      const l = langOf(c), t = DELETION_TEXT[l];
      const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
      const email = String(form.email ?? "").trim().toLowerCase().slice(0, 254);
      if (email) {
        deps.throttle(mailedTo(email), 3);
        const u = users.byEmail(email);
        const token = u ? deletionToken(u.id) : null;
        if (u && token && mailConfigured()) {
          const link = `${config.publicUrl}/account-deletion/confirm?t=${encodeURIComponent(token)}&l=${l}`;
          void sendSystemMail(u.email, t.subject, fill(t.mail, { email: u.email, link })).catch((err) => console.error("[account deletion]", (err as Error).message));
        }
      }
      return c.html(page(l, steps(l, path, t.sent)), 200, HEADERS);
    });
  }
  site.get("/account-deletion/confirm", (c) => {
    const l = lang(c), t = DELETION_TEXT[l], token = c.req.query("t") ?? "";
    const u = deletionTarget(token);
    if (!u) return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note">${esc(t.bad)}</p>`), 410, HEADERS);
    return c.html(page(l, `<h1>${esc(t.confirmHead)}</h1><p>${esc(fill(t.confirmLead, { email: u.email }))}</p><form method="post" action="/account-deletion/confirm?l=${l}"><input type="hidden" name="t" value="${esc(token)}"><button class="danger" type="submit">${esc(t.confirm)}</button></form>`), 200, HEADERS);
  });
  site.post("/account-deletion/confirm", async (c) => {
    const l = lang(c), t = DELETION_TEXT[l];
    if (!sameOrigin(c)) return c.text("Forbidden", 403);
    deps.throttle(`deletion-ip:${deps.clientIp(c)}`, 10);
    const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
    const u = deletionTarget(String(form.t ?? ""));
    if (!u) return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note">${esc(t.bad)}</p>`), 410, HEADERS);
    console.log(`[account deletion] ${u.id} deleted from the web deletion page`);
    await removeAccountById(u.id);
    return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note" role="status">${esc(t.done)}</p>`), 200, HEADERS);
  });
}
