import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import { mailConfigured, sendSystemMail } from "./accountmail.js";
import { originAllowed } from "./auth.js";
import { config } from "./config.js";
import { removeAccountById } from "./publicsignup.js";
import { now, users } from "./store.js";

/**
 * The public account-deletion page Google Play asks for (Play Console → App content → Data safety → « Delete account URL »:
 * a web page, reachable without the app, that says how to delete the account and its data; https://support.google.com/googleplay/android-developer/answer/13327111).
 * Apple's rule 5.1.1(v) is met inside the app (Settings → Delete my account → DELETE /api/account); this page is the web
 * way for someone who no longer has the app.
 *
 *   GET  /suppression-compte, /account-deletion           the steps (app, website) and a form « receive a deletion link »
 *   POST /suppression-compte, /account-deletion  email    always the same answer (no account enumeration); an account with
 *                                                          that address gets a link valid 1 hour (when the server sends mail)
 *   GET  /account-deletion/confirm?t=…                    the confirmation page (a mail scanner opening the link deletes nothing)
 *   POST /account-deletion/confirm  t                     deletes the account and everything in it, as DELETE /api/account
 *
 * The link is an HMAC-SHA-256 (key derived from SESSION_SECRET) over the account id, the expiry and the account's current
 * password hash, so it stops working once used (the account is gone) or once the password changes. Rate-limited per
 * address and per IP. No script, strict CSP, like /confidentialite.
 */
export const LINK_MS = 60 * 60_000;
export interface DeletionDeps { throttle(key: string, limit?: number): void; clientIp(c: Context): string }

type L = "fr" | "en";
const T: Record<L, Record<string, string>> = {
  fr: {
    title: "Supprimer ton compte Sklubot", lead: "Tu peux supprimer ton compte Sklubot et toutes ses données (bots, conversations, souvenirs, fichiers, routines, applis connectées, coffre) à tout moment. La suppression est définitive.",
    app: "Dans l'appli : Réglages → Supprimer mon compte, puis confirme (avec ton mot de passe, ou ton adresse e-mail si tu te connectes avec Google ou un lien).",
    web: "Sur le site de ton serveur : connecte-toi, puis Réglages → Compte → Supprimer mon compte.",
    mailHead: "Tu n'as plus accès à l'appli ni au site ?", mailLead: "Saisis l'adresse de ton compte : si un compte l'utilise, il reçoit un lien de suppression valable une heure.",
    email: "Adresse e-mail", send: "Recevoir le lien", sent: "Si un compte utilise cette adresse, un lien de suppression vient de lui être envoyé. Il est valable une heure.",
    noMail: "Ce serveur n'envoie pas d'e-mails : écris à la personne qui le gère pour demander la suppression, ou supprime ton compte depuis l'appli ou le site.",
    kept: "Ce qui est gardé : rien. Les données du compte sont effacées du serveur ; les sauvegardes du serveur, s'il y en a, s'effacent à leur rotation (la personne qui gère le serveur en fixe la durée).",
    confirmHead: "Confirmer la suppression", confirmLead: "Le compte {email} et toutes ses données vont être effacés. Ça ne peut pas être annulé.",
    confirm: "Supprimer définitivement", done: "Ton compte et ses données ont été supprimés.", bad: "Ce lien n'est plus valable. Demande-en un nouveau.",
    subject: "Suppression de ton compte Sklubot", mail: "Quelqu'un (sans doute toi) a demandé la suppression du compte Sklubot {email}.\n\nPour le supprimer avec toutes ses données, ouvre ce lien dans l'heure puis confirme :\n{link}\n\nSi tu n'as rien demandé, ignore ce message : rien ne sera supprimé.",
    other: "English version", otherHref: "/account-deletion", privacy: "Politique de confidentialité", privacyHref: "/confidentialite",
  },
  en: {
    title: "Delete your Sklubot account", lead: "You can delete your Sklubot account and all its data (bots, conversations, memories, files, routines, connected apps, vault) at any time. Deletion is permanent.",
    app: "In the app: Settings → Delete my account, then confirm (with your password, or your e-mail address if you sign in with Google or a link).",
    web: "On your server's website: sign in, then Settings → Account → Delete my account.",
    mailHead: "No access to the app or the website any more?", mailLead: "Type your account's address: if an account uses it, it gets a deletion link valid for one hour.",
    email: "E-mail address", send: "Send me the link", sent: "If an account uses this address, a deletion link was just sent to it. It is valid for one hour.",
    noMail: "This server does not send e-mails: write to whoever runs it to ask for the deletion, or delete your account from the app or the website.",
    kept: "What is kept: nothing. The account's data is erased from the server; the server's backups, if any, are erased as they rotate (whoever runs the server sets how long).",
    confirmHead: "Confirm the deletion", confirmLead: "The account {email} and all its data will be erased. This cannot be undone.",
    confirm: "Delete for good", done: "Your account and its data were deleted.", bad: "This link is no longer valid. Ask for a new one.",
    subject: "Deleting your Sklubot account", mail: "Someone (probably you) asked to delete the Sklubot account {email}.\n\nTo delete it with all its data, open this link within the hour and confirm:\n{link}\n\nIf you did not ask, ignore this message: nothing will be deleted.",
    other: "Version française", otherHref: "/suppression-compte", privacy: "Privacy policy", privacyHref: "/privacy",
  },
};
const esc = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[ch]!));
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => v[k] ?? "");
const css = "body{font-family:system-ui,-apple-system,sans-serif;background:#f5f6f7;color:#1e2024;margin:0;padding:24px 16px;line-height:1.6}main{max-width:640px;margin:0 auto;background:#fff;border:1px solid #e0e3e7;border-radius:14px;padding:24px 28px}h1{font-size:1.5rem;margin-top:0}h2{font-size:1.1rem;margin-top:1.4em}input{font:inherit;padding:8px 10px;border:1px solid #c9cdd2;border-radius:8px;width:100%;box-sizing:border-box;margin:6px 0 10px}button{font:inherit;padding:9px 16px;border:0;border-radius:8px;background:#1d5bff;color:#fff;cursor:pointer}button.danger{background:#c0392b}.note{background:#eef4ff;padding:10px 12px;border-radius:8px}.muted{color:#5a5f67;font-size:.95rem}a{color:#2a6fb8}@media(prefers-color-scheme:dark){body{background:#131416;color:#eceef1}main{background:#1a1c1f;border-color:#2b2e32}input{background:#111;color:#eee;border-color:#3a3d42}.note{background:#1f2a3d}.muted{color:#a7adb5}a{color:#79b0ee}}";
const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };
const page = (l: L, body: string) => `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(T[l].title)} — Sklubot</title><style>${css}</style></head><body><main>${body}<p class="muted"><a href="${T[l].privacyHref}">${esc(T[l].privacy)}</a> · <a href="${T[l].otherHref}">${esc(T[l].other)}</a></p></main></body></html>`;

function steps(l: L, path: string, note = ""): string {
  const t = T[l];
  const form = mailConfigured()
    ? `<p>${esc(t.mailLead)}</p><form method="post" action="${path}"><label>${esc(t.email)}<input type="email" name="email" required autocomplete="email" maxlength="254"></label><button type="submit">${esc(t.send)}</button></form>`
    : `<p>${esc(t.noMail)}</p>`;
  return `<h1>${esc(t.title)}</h1><p>${esc(t.lead)}</p><ol><li>${esc(t.app)}</li><li>${esc(t.web)}</li></ol>${note ? `<p class="note">${esc(note)}</p>` : ""}<h2>${esc(t.mailHead)}</h2>${form}<p class="muted">${esc(t.kept)}</p>`;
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

export function registerAccountDeletionPages(site: Hono, deps: DeletionDeps) {
  const sameOrigin = (c: Context) => originAllowed(c.req.header("origin") ?? null, c.req.header("host") ?? null);
  for (const [path, l] of [["/suppression-compte", "fr"], ["/account-deletion", "en"]] as const) {
    site.get(path, (c) => c.html(page(l, steps(l, path)), 200, HEADERS));
    site.post(path, async (c) => {
      if (!sameOrigin(c)) return c.text("Forbidden", 403);
      deps.throttle(`deletion-ip:${deps.clientIp(c)}`, 10);
      const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
      const email = String(form.email ?? "").trim().toLowerCase().slice(0, 254);
      if (email) {
        deps.throttle(`deletion-mail:${email}`, 3);
        const u = users.byEmail(email);
        const token = u ? deletionToken(u.id) : null;
        if (u && token && mailConfigured()) {
          const link = `${config.publicUrl}/account-deletion/confirm?t=${encodeURIComponent(token)}&l=${l}`;
          void sendSystemMail(u.email, T[l].subject, fill(T[l].mail, { email: u.email, link })).catch((err) => console.error("[account deletion]", (err as Error).message));
        }
      }
      return c.html(page(l, steps(l, path, T[l].sent)), 200, HEADERS);
    });
  }
  const lang = (c: Context): L => (c.req.query("l") === "en" ? "en" : "fr");
  site.get("/account-deletion/confirm", (c) => {
    const l = lang(c), t = T[l], token = c.req.query("t") ?? "";
    const u = deletionTarget(token);
    if (!u) return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note">${esc(t.bad)}</p>`), 410, HEADERS);
    return c.html(page(l, `<h1>${esc(t.confirmHead)}</h1><p>${esc(fill(t.confirmLead, { email: u.email }))}</p><form method="post" action="/account-deletion/confirm?l=${l}"><input type="hidden" name="t" value="${esc(token)}"><button class="danger" type="submit">${esc(t.confirm)}</button></form>`), 200, HEADERS);
  });
  site.post("/account-deletion/confirm", async (c) => {
    const l = lang(c), t = T[l];
    if (!sameOrigin(c)) return c.text("Forbidden", 403);
    deps.throttle(`deletion-ip:${deps.clientIp(c)}`, 10);
    const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
    const u = deletionTarget(String(form.t ?? ""));
    if (!u) return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note">${esc(t.bad)}</p>`), 410, HEADERS);
    console.log(`[account deletion] ${u.email} deleted from the web deletion page`);
    await removeAccountById(u.id);
    return c.html(page(l, `<h1>${esc(t.title)}</h1><p class="note">${esc(t.done)}</p>`), 200, HEADERS);
  });
}

/** In-app deletion for an account without a password (Google, e-mail link): the account's own address, typed again. */
export const confirmsByEmail = (u: { email: string }, typed: unknown) => typeof typed === "string" && typed.trim().toLowerCase() === u.email.trim().toLowerCase();
