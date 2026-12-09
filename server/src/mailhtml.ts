/**
 * The HTML version of the account e-mails (verification, sign-in and sign-up links, password reset, address
 * confirmation), in the palette H look (docs/DESIGN.md): a 560 px white card, the logo, the text, one blue button
 * (#1d5bff) and the link written out under it. Built FROM the plain-text e-mail, which is still sent as the text part
 * (multipart/alternative): the words are the same, nothing new to translate but the button.
 *
 * Every piece of text is escaped; the only link is the one the server made (an https/http URL from config.publicUrl).
 * Tables and inline styles because mail clients ignore <style> sheets and flex; `color-scheme: light dark` lets clients
 * that darken e-mails do it without inverting the button (RFC 2046 §5.1.4 for the alternative parts).
 */
import { byLocale } from "./lang/index.js";
import type { Locale } from "./shared.js";
import { textDir } from "./clientshared/locales.js";

export type MailAction = "verify" | "signIn" | "signUp" | "reset" | "confirm";

const BUTTON: Record<MailAction, Record<Locale, string>> = {
  verify: { fr: "Confirmer mon adresse", en: "Confirm my address", es: "Confirmar mi dirección", de: "Adresse bestätigen", it: "Conferma il mio indirizzo", pt: "Confirmar meu endereço", zh: "确认我的地址", ja: "アドレスを確認", ar: "تأكيد عنواني", hi: "मेरा पता कन्फ़र्म करें" },
  signIn: { fr: "Me connecter", en: "Sign me in", es: "Iniciar sesión", de: "Anmelden", it: "Accedi", pt: "Entrar", zh: "登录", ja: "ログイン", ar: "تسجيل الدخول", hi: "लॉग इन करें" },
  signUp: { fr: "Créer mon compte", en: "Create my account", es: "Crear mi cuenta", de: "Konto erstellen", it: "Crea il mio account", pt: "Criar minha conta", zh: "创建我的账号", ja: "アカウントを作成", ar: "إنشاء حسابي", hi: "मेरा अकाउंट बनाएँ" },
  reset: { fr: "Choisir un mot de passe", en: "Choose a password", es: "Elegir una contraseña", de: "Passwort wählen", it: "Scegli una password", pt: "Escolher uma senha", zh: "设置密码", ja: "パスワードを設定", ar: "اختيار كلمة مرور", hi: "पासवर्ड चुनें" },
  confirm: { fr: "Confirmer l'adresse", en: "Confirm the address", es: "Confirmar la dirección", de: "Adresse bestätigen", it: "Conferma l'indirizzo", pt: "Confirmar o endereço", zh: "确认地址", ja: "アドレスを確認", ar: "تأكيد العنوان", hi: "पता कन्फ़र्म करें" },
};
const IF_BUTTON: Record<Locale, string> = {
  fr: "Le bouton ne marche pas ? Copie ce lien dans ton navigateur :", en: "Button not working? Paste this link into your browser:",
  es: "¿No funciona el botón? Copia este enlace en tu navegador:", de: "Der Knopf geht nicht? Kopiere diesen Link in deinen Browser:",
  it: "Il pulsante non funziona? Copia questo link nel browser:", pt: "O botão não funciona? Copie este link no navegador:", zh: "按钮无法使用？请把这个链接复制到浏览器：",
  ja: "ボタンが動かないときは、このリンクをブラウザーに貼り付けてください：", ar: "الزر لا يعمل؟ الصق هذا الرابط في متصفحك:", hi: "बटन काम नहीं कर रहा? यह लिंक अपने ब्राउज़र में पेस्ट करें:",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, Helvetica, Arial, sans-serif";

/** The HTML part of an e-mail whose plain text contains `link` on a line of its own. */
export function mailHtml(text: string, link: string, action: MailAction, locale: Locale, logoUrl: string): string {
  const safeLink = /^https?:\/\//i.test(link) ? link : "#";
  const paragraphs = text.split(/\n{2,}/).map((block) => {
    const lines = block.split("\n");
    if (lines.some((l) => l.trim() === link)) {
      const before = lines.filter((l) => l.trim() !== link).map(esc).join("<br>");
      const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 8px"><tr><td style="border-radius:12px;background:#1d5bff"><a href="${esc(safeLink)}" style="display:inline-block;padding:13px 22px;border-radius:12px;background:#1d5bff;color:#ffffff;font:600 15px/20px ${FONT};text-decoration:none">${esc(byLocale(locale, BUTTON[action]))}</a></td></tr></table>`;
      const fallback = `<p style="margin:14px 0 20px;font:13px/19px ${FONT};color:#5b6069">${esc(byLocale(locale, IF_BUTTON))}<br><a href="${esc(safeLink)}" style="color:#1a50e0;word-break:break-all">${esc(link)}</a></p>`;
      return `${before ? `<p style="margin:0 0 4px;font:15px/23px ${FONT};color:#0a0b0d">${before}</p>` : ""}${button}${fallback}`;
    }
    const sign = block.startsWith("— ");
    return `<p style="margin:0 0 14px;font:${sign ? "13px/19px" : "15px/23px"} ${FONT};color:${sign ? "#5b6069" : "#0a0b0d"}">${lines.map(esc).join("<br>")}</p>`;
  }).join("\n");
  return `<!doctype html>
<html lang="${esc(locale)}" dir="${textDir(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>Sklubot</title></head>
<body style="margin:0;padding:0;background:#f5f6f7;color-scheme:light dark">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f6f7"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border-radius:20px;border:1px solid #e0e3e7">
<tr><td style="padding:28px 32px 6px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle"><img src="${esc(logoUrl)}" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px"></td><td style="vertical-align:middle;padding-left:10px;font:700 19px/24px ${FONT};color:#0a0b0d;letter-spacing:-0.01em">Sklubot</td></tr></table></td></tr>
<tr><td style="padding:18px 32px 26px">
${paragraphs}
</td></tr></table>
</td></tr></table>
</body></html>`;
}
