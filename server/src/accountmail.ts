/**
 * The server's own e-mails (SK-P0-10): "Mot de passe oublié ?", change of an account's e-mail address, and the SMTP
 * account the instance sends them with.
 *
 * Sending: Nodemailer's SMTP transport (https://nodemailer.com/smtp): `secure: true` is TLS from the first byte (port
 * 465); `secure: false` + `requireTLS: true` demands a STARTTLS upgrade (port 587) and fails without it; `secure: false`
 * alone upgrades with STARTTLS when the server offers it. `tls.servername` checks the certificate against the host name
 * when we connect to its resolved address. `connectionTimeout` / `greetingTimeout` / `socketTimeout` bound each step.
 *
 * Where the SMTP account comes from: the SMTP_* environment variables when SMTP_HOST is set (they win), else what the
 * instance owner (the oldest account, as in googlelogin.ts) saved in Settings → Account; the password is sealed (auth.ts).
 * A saved host on this server's own network is refused (botmail.ts relayAddress), as for the bots' relays; one given in
 * the environment is the operator's choice and is used as it is.
 *
 * Security rules of this file:
 *  - no account enumeration: "forgot password" answers the same whether the address has an account or not, and sends
 *    the e-mail after answering (no timing difference); a change to an address already in use looks the same as any
 *    other change while e-mail works (the confirmation is simply never sent);
 *  - tokens are 32 random bytes, only their SHA-256 is stored, single use (deleted when used), 30 minutes; a new request
 *    replaces the previous one;
 *  - a password reset signs every device out (all sessions deleted), then signs this browser in;
 *  - rate limits reuse routes.ts's throttle (per client address and per account / address);
 *  - state-changing public routes check Origin like the rest of the API; tokens and passwords are never logged;
 *  - every change leaves an audit line on the account.
 *
 * Change of address and Google: a Google link is kept by Google's account id (`sub`, googlelogin.ts), not by address,
 * so changing the Sklubot address keeps "Continuer avec Google" working for the same Google account. Workspace members
 * are stored by account id; invitations are matched against the account's current address when they are accepted.
 */
import net from "node:net"; import { localize, pickLocale } from "./lang/index.js"; import { byLocale } from "./lang/index.js";
import type { Context, Hono } from "hono";
import nodemailer from "nodemailer";
import { hashPasswordAsync, originAllowed, passwordProblem, seal, unseal, verifyPasswordAsync } from "./auth.js";
import { relayAddress } from "./botmail.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { hasPassword, ownerId } from "./googlelogin.js"; import { checkSecondFactor, twoFactorOn } from "./twofactor.js";
import { accountUseRefused, addressUnproven, checkTurnstile, claimAddress, emailGateBlocks, markVerified } from "./publicsignup.js";
import { mailHtml, type MailAction } from "./mailhtml.js"; import { operatorHeld } from "./hosted.js";
import type { Locale } from "./shared.js";
import { audit, clip, now, randomToken, sha256, users, type UserRecord } from "./store.js";
import type { SecondStep } from "./twofactor.js";

export const TOKEN_MS = 30 * 60_000;
const EMAIL_RE = /^[^@\s<>"'(),;:\\]+@[^@\s<>"'(),;:\\]+\.[^@\s<>"'(),;:\\]+$/;
export type TlsMode = "tls" | "starttls" | "none";
const TLS_MODES: TlsMode[] = ["tls", "starttls", "none"];

// ── The instance's SMTP account ─────────────────────────────────────────────
export interface SmtpSettings { host: string; port: number; tlsMode: TlsMode; username: string; password: string | null; from: string; source: "env" | "saved" }
interface SmtpRow { host: string; port: number; tls_mode: string; username: string; pass_enc: string | null; from_addr: string }

const defaultMode = (port: number): TlsMode => (port === 465 ? "tls" : "starttls");

export function smtpSettings(): SmtpSettings | null {
  const envHost = (process.env.SMTP_HOST ?? "").trim();
  if (envHost) {
    const port = Math.floor(Number(process.env.SMTP_PORT)) || 587;
    const mode = (process.env.SMTP_TLS ?? "").trim().toLowerCase() as TlsMode;
    const username = (process.env.SMTP_USER ?? "").trim();
    const from = (process.env.SMTP_FROM ?? "").trim() || (EMAIL_RE.test(username) ? username : "");
    return { host: envHost, port, tlsMode: TLS_MODES.includes(mode) ? mode : defaultMode(port), username, password: process.env.SMTP_PASS ?? null, from, source: "env" };
  }
  const r = q.get<SmtpRow>("SELECT * FROM instance_smtp WHERE id = 1");
  if (!r) return null;
  return { host: r.host, port: r.port, tlsMode: (TLS_MODES.includes(r.tls_mode as TlsMode) ? r.tls_mode : defaultMode(r.port)) as TlsMode, username: r.username, password: r.pass_enc ? unseal(r.pass_enc) : null, from: r.from_addr, source: "saved" };
}
/** Whether the server can send its own e-mails (an SMTP host and a sender address). */
export const mailConfigured = () => { const s = smtpSettings(); return !!s && !!s.from; };

export class AccountMailError extends Error { constructor(public status: 400 | 401 | 403 | 409 | 502, message: string) { super(message); } }

/** Sends one e-mail with the instance's SMTP account: the plain text, plus an HTML version when given (both parts,
 * multipart/alternative: Nodemailer's `text` and `html`, https://nodemailer.com/message/). Throws AccountMailError with a
 * readable reason. */
export async function sendSystemMail(to: string, subject: string, text: string, html?: string): Promise<void> {
  const s = smtpSettings();
  if (!s || !s.from) throw new AccountMailError(409, "This server cannot send e-mails yet (no SMTP account).");
  let host = s.host;
  try {
    if (s.source === "saved") host = await relayAddress(s.host);
  } catch (err) { throw new AccountMailError(502, (err as Error).message); }
  const transport = nodemailer.createTransport({
    host, port: s.port, secure: s.tlsMode === "tls", requireTLS: s.tlsMode === "starttls",
    auth: s.username ? { user: s.username, pass: s.password ?? "" } : undefined,
    tls: { servername: net.isIP(s.host) ? undefined : s.host },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({ from: { name: "Sklubot", address: s.from }, to, subject, text, ...(html ? { html } : {}) });
  } catch (err) {
    // Nodemailer's message carries the server's answer (e.g. "Invalid login: 535 …"), never the password.
    throw new AccountMailError(502, clip(String((err as Error).message ?? "send failed").replace(/\s+/g, " "), 300));
  } finally { transport.close(); }
}

/** The HTML part of a link e-mail (mailhtml.ts), with the server's logo (web/public/icon-192.png). */
export const linkMailHtml = (text: string, link: string, action: MailAction, locale: Locale) =>
  mailHtml(text, link, action, locale, `${config.publicUrl}/icon-192.png`);

/** Logs a failed background send without the recipient's link (the token is never logged). */
const logFailure = (what: string) => (err: unknown) => console.error(`[account-mail] ${what} not sent: ${(err as Error).message}`);

// ── Texts (French and English; English is the key) ─────────────────────────
const FR: Record<string, string> = {
  "Too many attempts. Wait a few minutes and try again.": "Trop d'essais. Attends quelques minutes puis réessaie.",
  "Cross-site request refused.": "Requête d'un autre site refusée.",
  "Enter a valid email address.": "Entre une adresse e-mail valide.",
  "Choose a password of at least 12 characters.": "Choisis un mot de passe d'au moins 12 caractères.",
  "That password is too common. Choose a less predictable one.": "Ce mot de passe est trop courant. Choisis-en un moins prévisible.",
  "Your password must not contain your email address or the product name.": "Ton mot de passe ne doit contenir ni ton adresse e-mail ni le nom du produit.",
  "This link has expired or was already used. Ask for a new one.": "Ce lien a expiré ou a déjà servi. Demande-en un nouveau.",
  "This server cannot send e-mails yet (no SMTP account).": "Ce serveur ne peut pas encore envoyer d'e-mails (aucun compte SMTP).",
  "The password is wrong.": "Le mot de passe est faux.",
  "Choose a password first (above): changing your address needs it.": "Choisis d'abord un mot de passe (au-dessus) : il faut le donner pour changer d'adresse.",
  "This is already your address.": "C'est déjà ton adresse.",
  "Your account is suspended: its e-mail address cannot be changed. Contact the support of the service.": "Ton compte est suspendu : son adresse e-mail ne peut pas être changée. Contacte l'assistance du service.",
  "This account already changed its address twice without confirming one. Open the link sent to your address, or create a new account with the right address.": "Ce compte a déjà changé deux fois d'adresse sans en confirmer une. Ouvre le lien envoyé à ton adresse, ou crée un nouveau compte avec la bonne adresse.",
  "This address is not allowed on this server.": "Cette adresse n'est pas autorisée sur ce serveur.",
  "This address is already used by another account.": "Cette adresse est déjà utilisée par un autre compte.",
  "Only the owner of this server can change this.": "Seule la personne qui gère ce serveur peut changer ça.",
  "These settings come from the server's environment (SMTP_HOST…): change them there.": "Ces réglages viennent de l'environnement du serveur (SMTP_HOST…) : change-les là-bas.",
  "Enter the SMTP server's name (e.g. smtp.gmail.com).": "Entre le nom du serveur SMTP (par exemple smtp.gmail.com).",
  "Enter a valid port (465 or 587 usually).": "Entre un port valide (465 ou 587 en général).",
  "Choose a security mode.": "Choisis un mode de sécurité.",
  "Enter the sender address (the From of the e-mails).": "Entre l'adresse d'expédition (l'expéditeur des e-mails).",
  "The SMTP server refused or did not answer: {detail}": "Le serveur SMTP a refusé ou n'a pas répondu : {detail}",
};
const m = (locale: Locale, english: string, vars: Record<string, string> = {}) =>
  localize(locale, english, FR).replace(/\{(\w+)\}/g, (_x, k: string) => vars[k] ?? "");
/** Before sign-in: the posted language, else the browser's (Accept-Language) among the 7, else English. */
const pickLoc = (value: unknown, acceptLanguage?: string | null): Locale => pickLocale(value, acceptLanguage);

/** The e-mails themselves, in the account's language. The plain text is the source; the link e-mails also get an HTML
 * part built from it (mailhtml.ts: every word escaped, the one link the server made). */
const MAILS = {
  reset: {
    fr: (link: string) => ({ subject: "Sklubot : choisis un nouveau mot de passe", text: `Bonjour,\n\nQuelqu'un (sans doute toi) a demandé à changer le mot de passe de ton compte Sklubot.\n\nPour choisir un nouveau mot de passe, ouvre ce lien (valable 30 minutes, une seule fois) :\n${link}\n\nTous les appareils connectés à ton compte seront déconnectés.\n\nSi ce n'est pas toi, ignore cet e-mail : ton mot de passe ne change pas.\n\n— Sklubot (${config.publicUrl})` }),
    en: (link: string) => ({ subject: "Sklubot: choose a new password", text: `Hello,\n\nSomeone (probably you) asked to change the password of your Sklubot account.\n\nTo choose a new password, open this link (valid 30 minutes, once):\n${link}\n\nEvery device signed in to your account will be signed out.\n\nIf it was not you, ignore this e-mail: your password does not change.\n\n— Sklubot (${config.publicUrl})` }),
    es: (link: string) => ({ subject: "Sklubot: elige una contraseña nueva", text: `Hola:\n\nAlguien (seguramente tú) ha pedido cambiar la contraseña de tu cuenta de Sklubot.\n\nPara elegir una contraseña nueva, abre este enlace (válido 30 minutos, una sola vez):\n${link}\n\nSe cerrará la sesión en todos los dispositivos conectados a tu cuenta.\n\nSi no has sido tú, ignora este correo: tu contraseña no cambia.\n\n— Sklubot (${config.publicUrl})` }),
    de: (link: string) => ({ subject: "Sklubot: Wähle ein neues Passwort", text: `Hallo,\n\njemand (wahrscheinlich du) hat darum gebeten, das Passwort deines Sklubot-Kontos zu ändern.\n\nUm ein neues Passwort zu wählen, öffne diesen Link (30 Minuten gültig, nur einmal):\n${link}\n\nAlle Geräte, die bei deinem Konto angemeldet sind, werden abgemeldet.\n\nWenn du das nicht warst, ignoriere diese E-Mail: Dein Passwort ändert sich nicht.\n\n— Sklubot (${config.publicUrl})` }),
    it: (link: string) => ({ subject: "Sklubot: scegli una nuova password", text: `Ciao,\n\nqualcuno (probabilmente tu) ha chiesto di cambiare la password del tuo account Sklubot.\n\nPer scegliere una nuova password, apri questo link (valido 30 minuti, una sola volta):\n${link}\n\nTutti i dispositivi connessi al tuo account verranno disconnessi.\n\nSe non sei stato tu, ignora questa email: la tua password non cambia.\n\n— Sklubot (${config.publicUrl})` }),
    pt: (link: string) => ({ subject: "Sklubot: escolha uma nova senha", text: `Olá,\n\nAlguém (provavelmente você) pediu para mudar a senha da sua conta Sklubot.\n\nPara escolher uma nova senha, abra este link (válido por 30 minutos, uma vez só):\n${link}\n\nTodos os aparelhos conectados à sua conta serão desconectados.\n\nSe não foi você, ignore este e-mail: sua senha não muda.\n\n— Sklubot (${config.publicUrl})` }),
    zh: (link: string) => ({ subject: "Sklubot：设置新密码", text: `你好，\n\n有人（大概是你）申请修改你 Sklubot 账号的密码。\n\n要设置新密码，请打开这个链接（30 分钟内有效，只能用一次）：\n${link}\n\n登录你账号的所有设备都会退出登录。\n\n如果不是你，请忽略这封邮件：你的密码不会改变。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: (link: string) => ({ subject: "Sklubot：新しいパスワードを設定", text: `こんにちは。\n\nSklubot アカウントのパスワード変更のリクエストがありました（たぶんあなたです）。\n\n新しいパスワードを設定するには、このリンクを開いてください（30分間・1回だけ有効）：\n${link}\n\nアカウントにログイン中のすべての端末はログアウトされます。\n\n心当たりがなければ、このメールは無視してください。パスワードは変わりません。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: (link: string) => ({ subject: "Sklubot: اختر كلمة مرور جديدة", text: `مرحبًا،\n\nطلب أحدهم (ربما أنت) تغيير كلمة مرور حسابك على Sklubot.\n\nلاختيار كلمة مرور جديدة، افتح هذا الرابط (صالح لمدة 30 دقيقة، ولمرة واحدة):\n${link}\n\nسيتم تسجيل الخروج من كل الأجهزة المتصلة بحسابك.\n\nإذا لم تكن أنت، فتجاهل هذه الرسالة: لن تتغير كلمة مرورك.\n\n— Sklubot (${config.publicUrl})` }),
    hi: (link: string) => ({ subject: "Sklubot: नया पासवर्ड चुनें", text: `नमस्ते,\n\nकिसी ने (शायद आपने) आपके Sklubot अकाउंट का पासवर्ड बदलने को कहा है।\n\nनया पासवर्ड चुनने के लिए यह लिंक खोलें (30 मिनट तक, सिर्फ़ एक बार मान्य):\n${link}\n\nआपके अकाउंट में लॉग इन सभी डिवाइस लॉग आउट हो जाएँगे।\n\nअगर यह आप नहीं थे, तो इस ईमेल को अनदेखा करें: आपका पासवर्ड नहीं बदलेगा।\n\n— Sklubot (${config.publicUrl})` }),
  },
  confirm: {
    fr: (link: string) => ({ subject: "Sklubot : confirme ta nouvelle adresse", text: `Bonjour,\n\nTu as demandé à utiliser cette adresse pour ton compte Sklubot.\n\nPour confirmer, ouvre ce lien (valable 30 minutes, une seule fois) :\n${link}\n\nSi ce n'est pas toi, ignore cet e-mail : rien ne change.\n\n— Sklubot (${config.publicUrl})` }),
    en: (link: string) => ({ subject: "Sklubot: confirm your new address", text: `Hello,\n\nYou asked to use this address for your Sklubot account.\n\nTo confirm, open this link (valid 30 minutes, once):\n${link}\n\nIf it was not you, ignore this e-mail: nothing changes.\n\n— Sklubot (${config.publicUrl})` }),
    es: (link: string) => ({ subject: "Sklubot: confirma tu nueva dirección", text: `Hola:\n\nHas pedido usar esta dirección para tu cuenta de Sklubot.\n\nPara confirmarlo, abre este enlace (válido 30 minutos, una sola vez):\n${link}\n\nSi no has sido tú, ignora este correo: no cambia nada.\n\n— Sklubot (${config.publicUrl})` }),
    de: (link: string) => ({ subject: "Sklubot: Bestätige deine neue Adresse", text: `Hallo,\n\ndu hast darum gebeten, diese Adresse für dein Sklubot-Konto zu verwenden.\n\nZum Bestätigen öffne diesen Link (30 Minuten gültig, nur einmal):\n${link}\n\nWenn du das nicht warst, ignoriere diese E-Mail: Es ändert sich nichts.\n\n— Sklubot (${config.publicUrl})` }),
    it: (link: string) => ({ subject: "Sklubot: conferma il tuo nuovo indirizzo", text: `Ciao,\n\nhai chiesto di usare questo indirizzo per il tuo account Sklubot.\n\nPer confermare, apri questo link (valido 30 minuti, una sola volta):\n${link}\n\nSe non sei stato tu, ignora questa email: non cambia nulla.\n\n— Sklubot (${config.publicUrl})` }),
    pt: (link: string) => ({ subject: "Sklubot: confirme seu novo endereço", text: `Olá,\n\nVocê pediu para usar este endereço na sua conta Sklubot.\n\nPara confirmar, abra este link (válido por 30 minutos, uma vez só):\n${link}\n\nSe não foi você, ignore este e-mail: nada muda.\n\n— Sklubot (${config.publicUrl})` }),
    zh: (link: string) => ({ subject: "Sklubot：确认你的新地址", text: `你好，\n\n你申请把这个地址用于你的 Sklubot 账号。\n\n要确认，请打开这个链接（30 分钟内有效，只能用一次）：\n${link}\n\n如果不是你，请忽略这封邮件：什么都不会改变。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: (link: string) => ({ subject: "Sklubot：新しいアドレスの確認", text: `こんにちは。\n\nこのアドレスを Sklubot アカウントで使うリクエストがありました。\n\n確認するには、このリンクを開いてください（30分間・1回だけ有効）：\n${link}\n\n心当たりがなければ、このメールは無視してください。何も変わりません。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: (link: string) => ({ subject: "Sklubot: أكّد عنوانك الجديد", text: `مرحبًا،\n\nطلبت استخدام هذا العنوان لحسابك على Sklubot.\n\nللتأكيد، افتح هذا الرابط (صالح لمدة 30 دقيقة، ولمرة واحدة):\n${link}\n\nإذا لم تكن أنت، فتجاهل هذه الرسالة: لن يتغير شيء.\n\n— Sklubot (${config.publicUrl})` }),
    hi: (link: string) => ({ subject: "Sklubot: अपना नया पता कन्फ़र्म करें", text: `नमस्ते,\n\nआपने अपने Sklubot अकाउंट के लिए यह पता इस्तेमाल करने को कहा है।\n\nकन्फ़र्म करने के लिए यह लिंक खोलें (30 मिनट तक, सिर्फ़ एक बार मान्य):\n${link}\n\nअगर यह आप नहीं थे, तो इस ईमेल को अनदेखा करें: कुछ नहीं बदलेगा।\n\n— Sklubot (${config.publicUrl})` }),
  },
  notice: {
    fr: (next: string) => ({ subject: "Sklubot : changement d'adresse demandé", text: `Bonjour,\n\nUn changement de l'adresse de ton compte Sklubot vers ${next} vient d'être demandé, avec ton mot de passe. Il ne prendra effet que si le lien envoyé à cette nouvelle adresse est ouvert dans les 30 minutes.\n\nSi ce n'est pas toi : connecte-toi, change ton mot de passe (Réglages → Compte), puis annule le changement en attente.\n\n— Sklubot (${config.publicUrl})` }),
    en: (next: string) => ({ subject: "Sklubot: change of address requested", text: `Hello,\n\nA change of your Sklubot account's address to ${next} was just requested, with your password. It only takes effect if the link sent to that new address is opened within 30 minutes.\n\nIf it was not you: sign in, change your password (Settings → Account), then cancel the pending change.\n\n— Sklubot (${config.publicUrl})` }),
    es: (next: string) => ({ subject: "Sklubot: cambio de dirección solicitado", text: `Hola:\n\nSe acaba de solicitar, con tu contraseña, cambiar la dirección de tu cuenta de Sklubot a ${next}. Solo se aplicará si el enlace enviado a esa nueva dirección se abre en los próximos 30 minutos.\n\nSi no has sido tú: inicia sesión, cambia tu contraseña (Ajustes → Cuenta) y cancela el cambio pendiente.\n\n— Sklubot (${config.publicUrl})` }),
    de: (next: string) => ({ subject: "Sklubot: Adressänderung angefordert", text: `Hallo,\n\ngerade wurde mit deinem Passwort angefordert, die Adresse deines Sklubot-Kontos in ${next} zu ändern. Das gilt nur, wenn der an diese neue Adresse gesendete Link innerhalb von 30 Minuten geöffnet wird.\n\nWenn du das nicht warst: Melde dich an, ändere dein Passwort (Einstellungen → Konto) und brich dann die ausstehende Änderung ab.\n\n— Sklubot (${config.publicUrl})` }),
    it: (next: string) => ({ subject: "Sklubot: richiesto un cambio di indirizzo", text: `Ciao,\n\nè appena stato chiesto, con la tua password, di cambiare l'indirizzo del tuo account Sklubot in ${next}. Avrà effetto solo se il link inviato a quel nuovo indirizzo viene aperto entro 30 minuti.\n\nSe non sei stato tu: accedi, cambia la password (Impostazioni → Account), poi annulla il cambio in sospeso.\n\n— Sklubot (${config.publicUrl})` }),
    pt: (next: string) => ({ subject: "Sklubot: mudança de endereço solicitada", text: `Olá,\n\nAcabou de ser solicitada, com a sua senha, a mudança do endereço da sua conta Sklubot para ${next}. Ela só vale se o link enviado a esse novo endereço for aberto nos próximos 30 minutos.\n\nSe não foi você: entre, mude sua senha (Configurações → Conta) e depois cancele a mudança pendente.\n\n— Sklubot (${config.publicUrl})` }),
    zh: (next: string) => ({ subject: "Sklubot：已申请更改地址", text: `你好，\n\n刚刚有人用你的密码申请把你 Sklubot 账号的地址改为 ${next}。只有在 30 分钟内打开发到那个新地址的链接，更改才会生效。\n\n如果不是你：请登录，修改密码（设置 → 账号），然后取消待处理的更改。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: (next: string) => ({ subject: "Sklubot：アドレス変更のリクエスト", text: `こんにちは。\n\nあなたのパスワードを使って、Sklubot アカウントのアドレスを ${next} に変更するリクエストがありました。新しいアドレスに送られたリンクが30分以内に開かれた場合だけ、変更されます。\n\n心当たりがなければ：ログインしてパスワードを変更し（設定 → アカウント）、保留中の変更を取り消してください。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: (next: string) => ({ subject: "Sklubot: طلب تغيير العنوان", text: `مرحبًا،\n\nتم للتو طلب تغيير عنوان حسابك على Sklubot إلى ${next} باستخدام كلمة مرورك. لن يسري التغيير إلا إذا فُتح الرابط المرسل إلى العنوان الجديد خلال 30 دقيقة.\n\nإذا لم تكن أنت: سجّل الدخول، وغيّر كلمة مرورك (الإعدادات ← الحساب)، ثم ألغِ التغيير المعلّق.\n\n— Sklubot (${config.publicUrl})` }),
    hi: (next: string) => ({ subject: "Sklubot: पता बदलने का अनुरोध", text: `नमस्ते,\n\nअभी-अभी आपके पासवर्ड से आपके Sklubot अकाउंट का पता ${next} में बदलने का अनुरोध किया गया है। यह बदलाव तभी होगा जब उस नए पते पर भेजा गया लिंक 30 मिनट के अंदर खोला जाए।\n\nअगर यह आप नहीं थे: लॉग इन करें, अपना पासवर्ड बदलें (सेटिंग्स → अकाउंट), फिर रुका हुआ बदलाव रद्द करें।\n\n— Sklubot (${config.publicUrl})` }),
  },
  signIn: {
    fr: (link: string) => ({ subject: "Sklubot : ton lien de connexion", text: `Bonjour,\n\nVoici ton lien pour te connecter à Sklubot (valable 15 minutes, une seule fois) :\n${link}\n\nSi tu n'as rien demandé, ignore cet e-mail : personne ne peut se connecter sans ce lien.\n\n— Sklubot (${config.publicUrl})` }),
    en: (link: string) => ({ subject: "Sklubot: your sign-in link", text: `Hello,\n\nHere is your link to sign in to Sklubot (valid 15 minutes, once):\n${link}\n\nIf you did not ask for it, ignore this e-mail: nobody can sign in without this link.\n\n— Sklubot (${config.publicUrl})` }),
    es: (link: string) => ({ subject: "Sklubot: tu enlace para iniciar sesión", text: `Hola:\n\nAquí tienes tu enlace para iniciar sesión en Sklubot (válido 15 minutos, una sola vez):\n${link}\n\nSi no has pedido nada, ignora este correo: nadie puede iniciar sesión sin este enlace.\n\n— Sklubot (${config.publicUrl})` }),
    de: (link: string) => ({ subject: "Sklubot: Dein Anmeldelink", text: `Hallo,\n\nhier ist dein Link, um dich bei Sklubot anzumelden (15 Minuten gültig, nur einmal):\n${link}\n\nWenn du nichts angefordert hast, ignoriere diese E-Mail: Ohne diesen Link kann sich niemand anmelden.\n\n— Sklubot (${config.publicUrl})` }),
    it: (link: string) => ({ subject: "Sklubot: il tuo link di accesso", text: `Ciao,\n\necco il tuo link per accedere a Sklubot (valido 15 minuti, una sola volta):\n${link}\n\nSe non hai chiesto nulla, ignora questa email: nessuno può accedere senza questo link.\n\n— Sklubot (${config.publicUrl})` }),
    pt: (link: string) => ({ subject: "Sklubot: seu link de login", text: `Olá,\n\nAqui está seu link para entrar no Sklubot (válido por 15 minutos, uma vez só):\n${link}\n\nSe você não pediu nada, ignore este e-mail: ninguém consegue entrar sem este link.\n\n— Sklubot (${config.publicUrl})` }),
    zh: (link: string) => ({ subject: "Sklubot：你的登录链接", text: `你好，\n\n这是你登录 Sklubot 的链接（15 分钟内有效，只能用一次）：\n${link}\n\n如果你没有申请，请忽略这封邮件：没有这个链接，谁都无法登录。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: (link: string) => ({ subject: "Sklubot：ログイン用リンク", text: `こんにちは。\n\nSklubot にログインするためのリンクです（15分間・1回だけ有効）：\n${link}\n\n心当たりがなければ、このメールは無視してください。このリンクがなければ誰もログインできません。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: (link: string) => ({ subject: "Sklubot: رابط تسجيل الدخول", text: `مرحبًا،\n\nإليك رابط تسجيل الدخول إلى Sklubot (صالح لمدة 15 دقيقة، ولمرة واحدة):\n${link}\n\nإذا لم تطلبه، فتجاهل هذه الرسالة: لا يمكن لأحد تسجيل الدخول بدون هذا الرابط.\n\n— Sklubot (${config.publicUrl})` }),
    hi: (link: string) => ({ subject: "Sklubot: आपका लॉग इन लिंक", text: `नमस्ते,\n\nSklubot में लॉग इन करने के लिए आपका लिंक यह है (15 मिनट तक, सिर्फ़ एक बार मान्य):\n${link}\n\nअगर आपने यह नहीं माँगा, तो इस ईमेल को अनदेखा करें: इस लिंक के बिना कोई लॉग इन नहीं कर सकता।\n\n— Sklubot (${config.publicUrl})` }),
  },
  signUp: {
    fr: (link: string) => ({ subject: "Sklubot : crée ton compte", text: `Bonjour,\n\nPour créer ton compte Sklubot avec cette adresse, ouvre ce lien (valable 15 minutes, une seule fois) :\n${link}\n\nSi tu n'as rien demandé, ignore cet e-mail : aucun compte n'est créé.\n\n— Sklubot (${config.publicUrl})` }),
    en: (link: string) => ({ subject: "Sklubot: create your account", text: `Hello,\n\nTo create your Sklubot account with this address, open this link (valid 15 minutes, once):\n${link}\n\nIf you did not ask for it, ignore this e-mail: no account is created.\n\n— Sklubot (${config.publicUrl})` }),
    es: (link: string) => ({ subject: "Sklubot: crea tu cuenta", text: `Hola:\n\nPara crear tu cuenta de Sklubot con esta dirección, abre este enlace (válido 15 minutos, una sola vez):\n${link}\n\nSi no has pedido nada, ignora este correo: no se crea ninguna cuenta.\n\n— Sklubot (${config.publicUrl})` }),
    de: (link: string) => ({ subject: "Sklubot: Erstelle dein Konto", text: `Hallo,\n\num dein Sklubot-Konto mit dieser Adresse zu erstellen, öffne diesen Link (15 Minuten gültig, nur einmal):\n${link}\n\nWenn du nichts angefordert hast, ignoriere diese E-Mail: Es wird kein Konto erstellt.\n\n— Sklubot (${config.publicUrl})` }),
    it: (link: string) => ({ subject: "Sklubot: crea il tuo account", text: `Ciao,\n\nper creare il tuo account Sklubot con questo indirizzo, apri questo link (valido 15 minuti, una sola volta):\n${link}\n\nSe non hai chiesto nulla, ignora questa email: non viene creato nessun account.\n\n— Sklubot (${config.publicUrl})` }),
    pt: (link: string) => ({ subject: "Sklubot: crie sua conta", text: `Olá,\n\nPara criar sua conta Sklubot com este endereço, abra este link (válido por 15 minutos, uma vez só):\n${link}\n\nSe você não pediu nada, ignore este e-mail: nenhuma conta é criada.\n\n— Sklubot (${config.publicUrl})` }),
    zh: (link: string) => ({ subject: "Sklubot：创建你的账号", text: `你好，\n\n要用这个地址创建你的 Sklubot 账号，请打开这个链接（15 分钟内有效，只能用一次）：\n${link}\n\n如果你没有申请，请忽略这封邮件：不会创建任何账号。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: (link: string) => ({ subject: "Sklubot：アカウントを作成", text: `こんにちは。\n\nこのアドレスで Sklubot アカウントを作成するには、このリンクを開いてください（15分間・1回だけ有効）：\n${link}\n\n心当たりがなければ、このメールは無視してください。アカウントは作成されません。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: (link: string) => ({ subject: "Sklubot: أنشئ حسابك", text: `مرحبًا،\n\nلإنشاء حسابك على Sklubot بهذا العنوان، افتح هذا الرابط (صالح لمدة 15 دقيقة، ولمرة واحدة):\n${link}\n\nإذا لم تطلبه، فتجاهل هذه الرسالة: لن يتم إنشاء أي حساب.\n\n— Sklubot (${config.publicUrl})` }),
    hi: (link: string) => ({ subject: "Sklubot: अपना अकाउंट बनाएँ", text: `नमस्ते,\n\nइस पते से अपना Sklubot अकाउंट बनाने के लिए यह लिंक खोलें (15 मिनट तक, सिर्फ़ एक बार मान्य):\n${link}\n\nअगर आपने यह नहीं माँगा, तो इस ईमेल को अनदेखा करें: कोई अकाउंट नहीं बनेगा।\n\n— Sklubot (${config.publicUrl})` }),
  },
  test: {
    fr: () => ({ subject: "Sklubot : e-mail de test", text: `Bonjour,\n\nCet e-mail de test confirme que ton serveur Sklubot sait envoyer des e-mails (mot de passe oublié, changement d'adresse).\n\n— Sklubot (${config.publicUrl})` }),
    en: () => ({ subject: "Sklubot: test e-mail", text: `Hello,\n\nThis test e-mail confirms that your Sklubot server can send e-mails (forgotten password, change of address).\n\n— Sklubot (${config.publicUrl})` }),
    es: () => ({ subject: "Sklubot: correo de prueba", text: `Hola:\n\nEste correo de prueba confirma que tu servidor de Sklubot puede enviar correos (contraseña olvidada, cambio de dirección).\n\n— Sklubot (${config.publicUrl})` }),
    de: () => ({ subject: "Sklubot: Test-E-Mail", text: `Hallo,\n\ndiese Test-E-Mail bestätigt, dass dein Sklubot-Server E-Mails senden kann (Passwort vergessen, Adressänderung).\n\n— Sklubot (${config.publicUrl})` }),
    it: () => ({ subject: "Sklubot: email di prova", text: `Ciao,\n\nquesta email di prova conferma che il tuo server Sklubot può inviare email (password dimenticata, cambio di indirizzo).\n\n— Sklubot (${config.publicUrl})` }),
    pt: () => ({ subject: "Sklubot: e-mail de teste", text: `Olá,\n\nEste e-mail de teste confirma que seu servidor Sklubot consegue enviar e-mails (senha esquecida, mudança de endereço).\n\n— Sklubot (${config.publicUrl})` }),
    zh: () => ({ subject: "Sklubot：测试邮件", text: `你好，\n\n这封测试邮件确认你的 Sklubot 服务器可以发送邮件（忘记密码、更改地址）。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: () => ({ subject: "Sklubot：テストメール", text: `こんにちは。\n\nこのテストメールで、あなたの Sklubot サーバーがメールを送れること（パスワードを忘れたとき、アドレス変更）を確認できました。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: () => ({ subject: "Sklubot: رسالة تجريبية", text: `مرحبًا،\n\nتؤكد هذه الرسالة التجريبية أن خادم Sklubot الخاص بك يستطيع إرسال الرسائل (نسيان كلمة المرور، تغيير العنوان).\n\n— Sklubot (${config.publicUrl})` }),
    hi: () => ({ subject: "Sklubot: टेस्ट ईमेल", text: `नमस्ते,\n\nयह टेस्ट ईमेल बताता है कि आपका Sklubot सर्वर ईमेल भेज सकता है (पासवर्ड भूलने पर, पता बदलने पर)।\n\n— Sklubot (${config.publicUrl})` }),
  },
};

/** "Recevoir un lien de connexion par e-mail" (emaillink.ts): sent after answering, never logged with its link. */
export function sendLinkMail(kind: "signIn" | "signUp", to: string, locale: Locale, link: string) {
  const mail = byLocale(locale, MAILS[kind])(link);
  setImmediate(() => { void sendSystemMail(to, mail.subject, mail.text, linkMailHtml(mail.text, link, kind, locale)).catch(logFailure(kind === "signIn" ? "sign-in link e-mail" : "sign-up link e-mail")); });
}

/** Security notices about the account (no link in them): what changed, and what to do if it was not its owner. */
const NOTICES = {
  googleLinked: {
    fr: () => ({ subject: "Sklubot : compte Google relié", text: `Bonjour,\n\nTon compte Sklubot est maintenant relié au compte Google de cette adresse : tu peux te connecter avec « Continuer avec Google ». Par sécurité, tes autres appareils ont été déconnectés.\n\nSi ce n'est pas toi, choisis un nouveau mot de passe avec « Mot de passe oublié ? » sur la page de connexion.\n\n— Sklubot (${config.publicUrl})` }),
    en: () => ({ subject: "Sklubot: Google account linked", text: `Hello,\n\nYour Sklubot account is now linked to the Google account of this address: you can sign in with “Continue with Google”. To be safe, your other devices were signed out.\n\nIf it was not you, choose a new password with “Forgot password?” on the sign-in page.\n\n— Sklubot (${config.publicUrl})` }),
    es: () => ({ subject: "Sklubot: cuenta de Google vinculada", text: `Hola:\n\nTu cuenta de Sklubot ya está vinculada a la cuenta de Google de esta dirección: puedes iniciar sesión con «Continuar con Google». Por seguridad, se ha cerrado la sesión en tus otros dispositivos.\n\nSi no has sido tú, elige una contraseña nueva con «¿Has olvidado tu contraseña?» en la página de inicio de sesión.\n\n— Sklubot (${config.publicUrl})` }),
    de: () => ({ subject: "Sklubot: Google-Konto verknüpft", text: `Hallo,\n\ndein Sklubot-Konto ist jetzt mit dem Google-Konto dieser Adresse verknüpft: Du kannst dich mit „Weiter mit Google“ anmelden. Zur Sicherheit wurden deine anderen Geräte abgemeldet.\n\nWenn du das nicht warst, wähle auf der Anmeldeseite über „Passwort vergessen?“ ein neues Passwort.\n\n— Sklubot (${config.publicUrl})` }),
    it: () => ({ subject: "Sklubot: account Google collegato", text: `Ciao,\n\nil tuo account Sklubot è ora collegato all'account Google di questo indirizzo: puoi accedere con «Continua con Google». Per sicurezza, gli altri tuoi dispositivi sono stati disconnessi.\n\nSe non sei stato tu, scegli una nuova password con «Password dimenticata?» nella pagina di accesso.\n\n— Sklubot (${config.publicUrl})` }),
    pt: () => ({ subject: "Sklubot: conta do Google vinculada", text: `Olá,\n\nSua conta Sklubot agora está vinculada à conta do Google deste endereço: você pode entrar com “Continuar com o Google”. Por segurança, seus outros dispositivos foram desconectados.\n\nSe não foi você, escolha uma nova senha com “Esqueceu a senha?” na página de login.\n\n— Sklubot (${config.publicUrl})` }),
    zh: () => ({ subject: "Sklubot：已关联 Google 账号", text: `你好，\n\n你的 Sklubot 账号现已关联到这个地址的 Google 账号：你可以用“使用 Google 继续”登录。为安全起见，你的其他设备已退出登录。\n\n如果不是你本人操作，请在登录页用“忘记密码？”设置一个新密码。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: () => ({ subject: "Sklubot：Google アカウントを連携しました", text: `こんにちは。\n\nあなたの Sklubot アカウントは、このアドレスの Google アカウントと連携されました。「Google で続ける」でログインできます。安全のため、ほかのデバイスはログアウトしました。\n\n心当たりがなければ、ログインページの「パスワードを忘れた？」から新しいパスワードを設定してください。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: () => ({ subject: "Sklubot: رُبط حساب Google", text: `مرحبًا،\n\nأصبح حسابك على Sklubot مرتبطًا بحساب Google لهذا العنوان: يمكنك تسجيل الدخول عبر «المتابعة باستخدام Google». حرصًا على الأمان، سُجّل خروج أجهزتك الأخرى.\n\nإذا لم تكن أنت، فاختر كلمة مرور جديدة عبر «نسيت كلمة المرور؟» في صفحة تسجيل الدخول.\n\n— Sklubot (${config.publicUrl})` }),
    hi: () => ({ subject: "Sklubot: Google अकाउंट लिंक हुआ", text: `नमस्ते,\n\nआपका Sklubot अकाउंट अब इस पते के Google अकाउंट से लिंक है: आप “Google के साथ जारी रखें” से लॉग इन कर सकते हैं। सुरक्षा के लिए, आपके बाकी डिवाइस लॉग आउट कर दिए गए हैं।\n\nअगर यह आप नहीं थे, तो लॉग इन पेज पर “पासवर्ड भूल गए?” से नया पासवर्ड चुनें।\n\n— Sklubot (${config.publicUrl})` }),
  },
  passwordAdded: {
    fr: () => ({ subject: "Sklubot : mot de passe ajouté", text: `Bonjour,\n\nUn mot de passe vient d'être ajouté à ton compte Sklubot : tu peux maintenant te connecter aussi avec ton adresse e-mail. Par sécurité, tes autres appareils ont été déconnectés.\n\nSi ce n'est pas toi, choisis un nouveau mot de passe avec « Mot de passe oublié ? » sur la page de connexion.\n\n— Sklubot (${config.publicUrl})` }),
    en: () => ({ subject: "Sklubot: password added", text: `Hello,\n\nA password was just added to your Sklubot account: you can now also sign in with your e-mail address. To be safe, your other devices were signed out.\n\nIf it was not you, choose a new password with “Forgot password?” on the sign-in page.\n\n— Sklubot (${config.publicUrl})` }),
    es: () => ({ subject: "Sklubot: contraseña añadida", text: `Hola:\n\nSe acaba de añadir una contraseña a tu cuenta de Sklubot: ahora también puedes iniciar sesión con tu correo electrónico. Por seguridad, se ha cerrado la sesión en tus otros dispositivos.\n\nSi no has sido tú, elige una contraseña nueva con «¿Has olvidado tu contraseña?» en la página de inicio de sesión.\n\n— Sklubot (${config.publicUrl})` }),
    de: () => ({ subject: "Sklubot: Passwort hinzugefügt", text: `Hallo,\n\ndeinem Sklubot-Konto wurde gerade ein Passwort hinzugefügt: Du kannst dich jetzt auch mit deiner E-Mail-Adresse anmelden. Zur Sicherheit wurden deine anderen Geräte abgemeldet.\n\nWenn du das nicht warst, wähle auf der Anmeldeseite über „Passwort vergessen?“ ein neues Passwort.\n\n— Sklubot (${config.publicUrl})` }),
    it: () => ({ subject: "Sklubot: password aggiunta", text: `Ciao,\n\nuna password è appena stata aggiunta al tuo account Sklubot: ora puoi accedere anche con il tuo indirizzo email. Per sicurezza, gli altri tuoi dispositivi sono stati disconnessi.\n\nSe non sei stato tu, scegli una nuova password con «Password dimenticata?» nella pagina di accesso.\n\n— Sklubot (${config.publicUrl})` }),
    pt: () => ({ subject: "Sklubot: senha adicionada", text: `Olá,\n\nUma senha acaba de ser adicionada à sua conta Sklubot: agora você também pode entrar com seu e-mail. Por segurança, seus outros dispositivos foram desconectados.\n\nSe não foi você, escolha uma nova senha com “Esqueceu a senha?” na página de login.\n\n— Sklubot (${config.publicUrl})` }),
    zh: () => ({ subject: "Sklubot：已添加密码", text: `你好，\n\n你的 Sklubot 账号刚刚添加了密码：现在你也可以用邮箱地址登录。为安全起见，你的其他设备已退出登录。\n\n如果不是你本人操作，请在登录页用“忘记密码？”设置一个新密码。\n\n— Sklubot（${config.publicUrl}）` }),
    ja: () => ({ subject: "Sklubot：パスワードを追加しました", text: `こんにちは。\n\nあなたの Sklubot アカウントにパスワードが追加されました。メールアドレスでもログインできます。安全のため、ほかのデバイスはログアウトしました。\n\n心当たりがなければ、ログインページの「パスワードを忘れた？」から新しいパスワードを設定してください。\n\n— Sklubot（${config.publicUrl}）` }),
    ar: () => ({ subject: "Sklubot: أُضيفت كلمة مرور", text: `مرحبًا،\n\nأُضيفت للتو كلمة مرور إلى حسابك على Sklubot: يمكنك الآن تسجيل الدخول ببريدك الإلكتروني أيضًا. حرصًا على الأمان، سُجّل خروج أجهزتك الأخرى.\n\nإذا لم تكن أنت، فاختر كلمة مرور جديدة عبر «نسيت كلمة المرور؟» في صفحة تسجيل الدخول.\n\n— Sklubot (${config.publicUrl})` }),
    hi: () => ({ subject: "Sklubot: पासवर्ड जोड़ा गया", text: `नमस्ते,\n\nआपके Sklubot अकाउंट में अभी एक पासवर्ड जोड़ा गया है: अब आप अपने ईमेल से भी लॉग इन कर सकते हैं। सुरक्षा के लिए, आपके बाकी डिवाइस लॉग आउट कर दिए गए हैं।\n\nअगर यह आप नहीं थे, तो लॉग इन पेज पर “पासवर्ड भूल गए?” से नया पासवर्ड चुनें।\n\n— Sklubot (${config.publicUrl})` }),
  },
};
/** Sent after answering; nothing when this server sends no e-mail. */
export function sendNoticeMail(kind: keyof typeof NOTICES, user: Pick<UserRecord, "email" | "locale">) {
  if (!mailConfigured()) return;
  const mail = byLocale(user.locale, NOTICES[kind])();
  setImmediate(() => { void sendSystemMail(user.email, mail.subject, mail.text).catch(logFailure("account notice e-mail")); });
}

/** Sends the account its link to choose a password, after answering (an existing account must not answer more slowly than an unknown one). */
export function sendPasswordLink(user: Pick<UserRecord, "id" | "email" | "locale">) {
  const link = `${config.publicUrl}/?reset=${encodeURIComponent(newResetToken(user.id))}`;
  const mail = byLocale(user.locale, MAILS.reset)(link);
  setImmediate(() => { void sendSystemMail(user.email, mail.subject, mail.text, linkMailHtml(mail.text, link, "reset", user.locale)).catch(logFailure("password reset e-mail")); });
}

// ── Tokens ──────────────────────────────────────────────────────────────────
function newResetToken(userId: string): string {
  const token = randomToken(32);
  q.tx(() => {
    // One clock reading: the link lives exactly TOKEN_MS (two readings could differ by a millisecond).
    const t = now();
    q.run("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?", userId, t);
    q.run("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", sha256(token), userId, t, t + TOKEN_MS);
  });
  return token;
}
/** The account a reset link belongs to, without using it up (to show the form or say it expired). */
function peekReset(token: string): string | null {
  if (!token || token.length > 200) return null;
  const r = q.get<{ user_id: string; expires_at: number }>("SELECT user_id, expires_at FROM password_resets WHERE token_hash = ?", sha256(token));
  return r && r.expires_at >= now() ? r.user_id : null;
}
/** Uses a reset link: it is deleted whatever happens next (single use). */
function takeReset(token: string): string | null {
  if (!token || token.length > 200) return null;
  const h = sha256(token);
  const r = q.get<{ user_id: string; expires_at: number }>("SELECT user_id, expires_at FROM password_resets WHERE token_hash = ?", h);
  if (r) q.run("DELETE FROM password_resets WHERE token_hash = ?", h);
  return r && r.expires_at >= now() ? r.user_id : null;
}
/** Called whenever the password changes by any route: older reset links stop working. */
export const dropResetLinks = (userId: string) => q.run("DELETE FROM password_resets WHERE user_id = ?", userId);

interface PendingChange { email: string; expiresAt: number }
function pendingChange(userId: string): PendingChange | null {
  const r = q.get<{ new_email: string; expires_at: number }>("SELECT new_email, expires_at FROM email_changes WHERE user_id = ? AND expires_at >= ? ORDER BY created_at DESC LIMIT 1", userId, now());
  return r ? { email: r.new_email, expiresAt: r.expires_at } : null;
}

/** Changes the address (UNIQUE COLLATE NOCASE on users.email). False when another account took it. */
function applyEmail(userId: string, email: string): boolean {
  const other = users.byEmail(email);
  if (other && other.id !== userId) return false;
  try {
    q.tx(() => {
      q.run("UPDATE users SET email = ? WHERE id = ?", email, userId);
      // Links sent to the old address stop working.
      q.run("DELETE FROM password_resets WHERE user_id = ?", userId);
      q.run("DELETE FROM email_changes WHERE user_id = ?", userId);
    });
  } catch (err) {
    if (/UNIQUE/i.test((err as Error).message)) return false;
    throw err;
  }
  return true;
}

const cleanEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();
const validEmail = (e: string) => e.length <= 200 && EMAIL_RE.test(e);
const allowedHere = (e: string) => !config.allowedEmails.length || config.allowedEmails.includes(e);

// ── Routes ──────────────────────────────────────────────────────────────────
/** What routes.ts lends us (the same helpers as googlelogin.ts). */
export interface AccountMailDeps {
  throttle(key: string, limit?: number): void;
  clientIp(c: Context): string;
  startSession(c: Context, userId: string, via?: string): SecondStep | null;
  publicUser(u: UserRecord): unknown;
}

/** Localised errors; the throttle's refusal (thrown by routes.ts) becomes a localised 403. */
function handle(localeOf: (c: Context, b: Record<string, unknown>) => Locale, fn: (c: Context, locale: Locale, b: Record<string, unknown>) => Promise<Response> | Response) {
  return async (c: Context) => {
    const b = c.req.method === "GET" || c.req.method === "DELETE" ? {} : ((await c.req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
    const locale = localeOf(c, b && typeof b === "object" ? b : {});
    try {
      return await fn(c, locale, b && typeof b === "object" ? b : {});
    } catch (err) {
      if (err instanceof AccountMailError) return c.json({ error: m(locale, err.message) }, err.status);
      if (err instanceof Error && /Too many attempts/.test(err.message)) return c.json({ error: m(locale, "Too many attempts. Wait a few minutes and try again.") }, 403);
      throw err;
    }
  };
}
/**
 * The rate-limit key of an address the server writes to because someone typed it (forgotten password, sign-in link,
 * change of address, account deletion): one count for all these ways, 3 per quarter hour, so they do not add up.
 */
export const mailedTo = (email: string) => `mailed-to:${email.trim().toLowerCase()}`;
/** An account the operator suspended keeps its address (heldaddress.ts). */
const assertNotHeld = (userId: string) => { if (operatorHeld(userId)) throw new AccountMailError(403, "Your account is suspended: its e-mail address cannot be changed. Contact the support of the service."); };
/** Changes of address an account may ask for before it has confirmed any (kept in the activity log, so a restart forgets nothing). */
const UNCONFIRMED_CHANGES = 2;
const askedChanges = (userId: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE user_id = ? AND kind = 'account' AND text LIKE 'E-mail address change to % requested%'", userId)!.n;
const publicLoc = (c: Context, b: Record<string, unknown>) => pickLoc(b.locale, c.req.header("accept-language"));
const userLoc = (c: Context) => (c.get("user") as UserRecord).locale;
const sameSite = (c: Context) => { if (!originAllowed(c.req.header("origin"), c.req.header("host"))) throw new AccountMailError(403, "Cross-site request refused."); };

/** Routes reachable without a session (mounted before the session middleware). */
export function registerAccountMailPublic(api: Hono<any>, deps: AccountMailDeps) {
  // Whether "forgot password" can send anything (instance-wide, says nothing about any account).
  api.get("/auth/password/status", (c) => c.json({ mail: mailConfigured() }));

  api.post("/auth/password/forgot", handle(publicLoc, async (c, locale, b) => {
    sameSite(c);
    const email = cleanEmail(b.email);
    deps.throttle(`forgot-ip:${deps.clientIp(c)}`, 10);
    if (!validEmail(email)) throw new AccountMailError(400, "Enter a valid email address.");
    deps.throttle(mailedTo(email), 3);
    if (!mailConfigured()) throw new AccountMailError(409, "This server cannot send e-mails yet (no SMTP account).");
    // Open servers (publicsignup.ts): the same anti-robot check as the e-mail link, for every address (says nothing about
    // accounts). Fails closed: a missing or refused token, or Siteverify unreachable, sends nothing. No-op without Turnstile keys.
    if (config.openSignup) await checkTurnstile(b.turnstileToken, deps.clientIp(c));
    const user = users.byEmail(email);
    if (user) {
      sendPasswordLink(user);
      audit(user.id, "account", "Password reset e-mail requested");
    }
    return c.json({ ok: true });
  }));

  // Is this link still good? (Shown before the new-password form; it does not use the link up.)
  api.post("/auth/password/reset/check", handle(publicLoc, (c, _locale, b) => {
    sameSite(c);
    deps.throttle(`reset-ip:${deps.clientIp(c)}`, 30);
    return c.json({ valid: !!peekReset(String(b.token ?? "")) });
  }));

  api.post("/auth/password/reset", handle(publicLoc, async (c, _locale, b) => {
    sameSite(c);
    deps.throttle(`reset-ip:${deps.clientIp(c)}`, 30);
    const password = String(b.password ?? "");
    // Checked before the link is used, so a too-short password does not burn it.
    const pwProblem = passwordProblem(password); if (pwProblem) throw new AccountMailError(400, pwProblem);
    const userId = takeReset(String(b.token ?? ""));
    const user = userId ? users.byId(userId) : null;
    if (!user) throw new AccountMailError(400, "This link has expired or was already used. Ask for a new one.");
    const passHash = await hashPasswordAsync(password); // load fix 5: hashed off the main thread
    // The link was opened from the address: that proves it (an account still waiting for it starts from here).
    claimAddress(user.id, "password reset");
    q.tx(() => {
      q.run("UPDATE users SET pass_hash = ? WHERE id = ?", passHash, user.id);
      // Every device is signed out, and every other way in that was handed out is withdrawn.
      q.run("DELETE FROM sessions WHERE user_id = ?", user.id);
      q.run("DELETE FROM password_resets WHERE user_id = ?", user.id);
      q.run("DELETE FROM sign_in_links WHERE user_id = ?", user.id);
    });
    audit(user.id, "account", "Password reset with an e-mail link (every device signed out)");
    if (!hasPassword(user)) sendNoticeMail("passwordAdded", user);
    // Two-factor stays on: the new password is saved, but signing in still needs the code (or a recovery code).
    const second = deps.startSession(c, user.id, "password reset");
    if (second) return c.json(second);
    return c.json({ user: deps.publicUser(users.byId(user.id)!) });
  }));

  // The link sent to a new address. Opened in a browser that is not signed in to the account, it asks for the password.
  api.post("/auth/email/confirm", handle(publicLoc, async (c, locale, b) => {
    sameSite(c);
    deps.throttle(`email-confirm-ip:${deps.clientIp(c)}`, 30);
    const token = String(b.token ?? "");
    const h = token && token.length <= 200 ? sha256(token) : "";
    const r = h ? q.get<{ user_id: string; new_email: string; expires_at: number }>("SELECT user_id, new_email, expires_at FROM email_changes WHERE token_hash = ?", h) : undefined;
    const user = r && r.expires_at >= now() ? users.byId(r.user_id) : null;
    const refused = user ? await accountUseRefused(c, user, b.password, locale, deps.throttle) : null;
    if (refused) return refused;
    if (user) assertNotHeld(user.id);
    const used = Number(q.run("DELETE FROM email_changes WHERE token_hash = ?", h).changes) === 1;
    if (!r || !user || !used) throw new AccountMailError(400, "This link has expired or was already used. Ask for a new one.");
    if (!allowedHere(r.new_email)) throw new AccountMailError(403, "This address is not allowed on this server.");
    const old = user.email;
    if (!applyEmail(user.id, r.new_email)) throw new AccountMailError(409, "This address is already used by another account.");
    // The link was opened from the new address: that address is proven (publicsignup.ts e-mail verification).
    markVerified(user.id);
    audit(user.id, "account", `E-mail address changed from ${old} to ${r.new_email} (confirmed by e-mail)`);
    return c.json({ ok: true, email: r.new_email });
  }));
}

/** Routes for signed-in people (after the session middleware, which sets c.get("user") and checks Origin). */
export function registerAccountMailPrivate(api: Hono<any>, deps: AccountMailDeps) {
  const ownerOnly = (c: Context) => {
    const user = c.get("user") as UserRecord;
    if (ownerId() !== user.id) throw new AccountMailError(403, "Only the owner of this server can change this.");
    return user;
  };
  const view = () => {
    const s = smtpSettings();
    return { configured: !!s && !!s.from, source: s?.source ?? null, host: s?.host ?? "", port: s?.port ?? 587, tlsMode: s?.tlsMode ?? "starttls", username: s?.username ?? "", hasPassword: !!s?.password, from: s?.from ?? "" };
  };

  // ── The account's address ──
  api.get("/account/email", (c) => {
    const user = c.get("user") as UserRecord;
    return c.json({ email: user.email, pending: pendingChange(user.id), mail: mailConfigured(), hasPassword: hasPassword(user), twoFactor: twoFactorOn(user.id) });
  });

  api.post("/account/email", handle(userLoc, async (c, _locale, b) => {
    const user = c.get("user") as UserRecord;
    deps.throttle(`pw:${user.id}`);
    if (!hasPassword(user)) throw new AccountMailError(409, "Choose a password first (above): changing your address needs it.");
    if (!(await verifyPasswordAsync(String(b.password ?? ""), user.passHash))) throw new AccountMailError(401, "The password is wrong."); // load fix 5: off the main thread, like sign-in
    // L37: with two-factor sign-in on, a new address also needs a current code (a stolen session plus the password is not enough).
    if (twoFactorOn(user.id) && !checkSecondFactor(user.id, String(b.code ?? ""))) throw new AccountMailError(401, "Type the current code of your two-factor app to change your address.");
    const email = cleanEmail(b.email);
    if (!validEmail(email)) throw new AccountMailError(400, "Enter a valid email address.");
    if (email === user.email.toLowerCase()) throw new AccountMailError(400, "This is already your address.");
    if (!allowedHere(email)) throw new AccountMailError(403, "This address is not allowed on this server.");
    const unconfirmed = emailGateBlocks(user.id);
    assertNotHeld(user.id);
    if (unconfirmed && askedChanges(user.id) >= UNCONFIRMED_CHANGES) throw new AccountMailError(403, "This account already changed its address twice without confirming one. Open the link sent to your address, or create a new account with the right address.");

    if (!mailConfigured()) {
      // No e-mail on this server: the password check is the only proof, and the change applies now (nobody is told).
      if (!applyEmail(user.id, email)) throw new AccountMailError(409, "This address is already used by another account.");
      addressUnproven(user.id);
      audit(user.id, "account", `E-mail address changed from ${user.email} to ${email} (no e-mail server: applied after the password check)`);
      return c.json({ applied: true, user: deps.publicUser(users.byId(user.id)!), pending: null });
    }

    deps.throttle(`email-change-ip:${deps.clientIp(c)}`, 10);
    // Past the limit of this address nothing is sent, and the answer stays the same (a taken address gets nothing either).
    let room = true;
    try { deps.throttle(mailedTo(email), 3); } catch { room = false; }
    // The link already sent there stays good.
    if (!room && pendingChange(user.id)?.email === email) return c.json({ applied: false, pending: pendingChange(user.id) });
    const token = randomToken(32);
    q.tx(() => {
      const t = now();
      q.run("DELETE FROM email_changes WHERE user_id = ? OR expires_at < ?", user.id, t);
      q.run("INSERT INTO email_changes (token_hash, user_id, new_email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", sha256(token), user.id, email, t, t + TOKEN_MS);
    });
    audit(user.id, "account", `E-mail address change to ${email} requested (confirmation link sent to the new address)`);
    const taken = !!users.byEmail(email);
    const confirmLink = `${config.publicUrl}/?email_change=${encodeURIComponent(token)}`;
    const confirm = byLocale(user.locale, MAILS.confirm)(confirmLink);
    const notice = byLocale(user.locale, MAILS.notice)(email);
    setImmediate(() => {
      // An address that already has an account gets nothing (the answer above is the same, so nothing is revealed).
      if (!taken && room) void sendSystemMail(email, confirm.subject, confirm.text, linkMailHtml(confirm.text, confirmLink, "confirm", user.locale)).catch(logFailure("address confirmation e-mail"));
      // An address nobody has confirmed may be someone else's: it is not told about the changes.
      if (!unconfirmed) void sendSystemMail(user.email, notice.subject, notice.text).catch(logFailure("change-of-address notice"));
    });
    return c.json({ applied: false, pending: pendingChange(user.id) });
  }));

  api.delete("/account/email/pending", (c) => {
    const user = c.get("user") as UserRecord;
    const had = pendingChange(user.id);
    q.run("DELETE FROM email_changes WHERE user_id = ?", user.id);
    if (had) audit(user.id, "account", `Pending e-mail address change to ${had.email} cancelled`);
    return c.json({ pending: null });
  });

  // ── The owner's SMTP settings (the password is never sent back, only whether one is saved) ──
  api.get("/settings/smtp", handle(userLoc, (c) => { ownerOnly(c); return c.json(view()); }));

  api.put("/settings/smtp", handle(userLoc, (c, _locale, b) => {
    const user = ownerOnly(c);
    if (smtpSettings()?.source === "env") throw new AccountMailError(409, "These settings come from the server's environment (SMTP_HOST…): change them there.");
    const host = String(b.host ?? "").trim().toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host) || host.length > 200) throw new AccountMailError(400, "Enter the SMTP server's name (e.g. smtp.gmail.com).");
    const port = Number(b.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AccountMailError(400, "Enter a valid port (465 or 587 usually).");
    const tlsMode = String(b.tlsMode ?? "") as TlsMode;
    if (!TLS_MODES.includes(tlsMode)) throw new AccountMailError(400, "Choose a security mode.");
    const from = cleanEmail(b.from);
    if (!validEmail(from)) throw new AccountMailError(400, "Enter the sender address (the From of the e-mails).");
    const username = String(b.username ?? "").trim().slice(0, 200);
    const cur = q.get<{ pass_enc: string | null }>("SELECT pass_enc FROM instance_smtp WHERE id = 1");
    // Empty keeps the saved password; null removes it.
    const pass = b.password === null ? null : typeof b.password === "string" && b.password ? seal(b.password.slice(0, 500)) : cur?.pass_enc ?? null;
    q.run(`INSERT INTO instance_smtp (id, host, port, tls_mode, username, pass_enc, from_addr, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET host = excluded.host, port = excluded.port, tls_mode = excluded.tls_mode, username = excluded.username, pass_enc = excluded.pass_enc,
      from_addr = excluded.from_addr, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, host, port, tlsMode, username, pass, from, now(), user.id);
    audit(user.id, "account", `Server e-mail (SMTP) settings saved: ${host}:${port} (${tlsMode})`);
    return c.json(view());
  }));

  // The owner's bot relay (Settings → E-mail) reused for the server's own e-mails: the sealed password is copied on the
  // server, never sent to the browser. Sender = the relay's user name, which must be an e-mail address.
  api.post("/settings/smtp/from-relay", handle(userLoc, (c) => {
    const user = ownerOnly(c);
    if (smtpSettings()?.source === "env") throw new AccountMailError(409, "These settings come from the server's environment (SMTP_HOST…): change them there.");
    const r = q.get<{ host: string; port: number; secure: number; username: string; pass_enc: string | null }>("SELECT host, port, secure, username, pass_enc FROM mail_relays WHERE user_id = ?", user.id);
    if (!r || !r.pass_enc) throw new AccountMailError(409, "Your bots' relay (Settings → E-mail) has no saved password.");
    const from = cleanEmail(r.username);
    if (!validEmail(from)) throw new AccountMailError(409, "Your bots' relay user name is not an e-mail address: fill in this form instead.");
    q.run(`INSERT INTO instance_smtp (id, host, port, tls_mode, username, pass_enc, from_addr, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET host = excluded.host, port = excluded.port, tls_mode = excluded.tls_mode, username = excluded.username, pass_enc = excluded.pass_enc,
      from_addr = excluded.from_addr, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, r.host, r.port, r.secure ? "tls" : "starttls", r.username.trim(), r.pass_enc, from, now(), user.id);
    audit(user.id, "account", `Server e-mail (SMTP) set from the bots' relay: ${r.host}:${r.port}`);
    return c.json(view());
  }));

  api.delete("/settings/smtp", handle(userLoc, (c) => {
    const user = ownerOnly(c);
    q.run("DELETE FROM instance_smtp WHERE id = 1");
    audit(user.id, "account", "Server e-mail (SMTP) settings removed");
    return c.json(view());
  }));

  // A test e-mail, to the owner's own address only (so this cannot be used to write to anyone).
  api.post("/settings/smtp/test", handle(userLoc, async (c, locale) => {
    const user = ownerOnly(c);
    deps.throttle(`smtp-test:${user.id}`, 10);
    const mail = byLocale(user.locale, MAILS.test)();
    try {
      await sendSystemMail(user.email, mail.subject, mail.text);
    } catch (err) {
      const detail = err instanceof AccountMailError && err.status === 409 ? null : (err as Error).message;
      audit(user.id, "account", "Server test e-mail failed");
      if (!detail) throw err;
      return c.json({ error: m(locale, "The SMTP server refused or did not answer: {detail}", { detail }) }, 502);
    }
    audit(user.id, "account", `Server test e-mail sent to ${user.email}`);
    return c.json({ ok: true, to: user.email });
  }));
}
