/**
 * Platform item 3 (DS-BOT line 135): ready-made mailbox settings per provider, for the bot's mailbox (IMAP, BotChannels)
 * and the server's own e-mails (SMTP, AccountRecovery). Shared by the server, the web app and the phone app.
 * Every host and port below was read on the provider's own help page (`doc`, read 29/11/2026). A provider not listed
 * here is typed by hand, as before. Not listed on purpose: Orange (no official page with the settings found this time),
 * Proton (needs its Bridge application on the same computer).
 */
export interface MailPreset {
  id: string;
  label: string;
  /** Address domains that belong to this provider (lower case). */
  domains: string[];
  imap: { host: string; port: number };
  /** tlsMode as in accountmail.ts: "tls" = encrypted from the start (465), "starttls" = upgraded (587). */
  smtp: { host: string; port: number; tlsMode: "tls" | "starttls" };
  /** The provider asks for an app password (not the account's usual one). */
  appPassword: boolean;
  doc: string;
}

export const MAIL_PRESETS: readonly MailPreset[] = [
  // https://developers.google.com/workspace/gmail/imap/imap-smtp — imap.gmail.com 993 SSL; smtp.gmail.com 465 SSL or 587 STARTTLS.
  { id: "gmail", label: "Gmail", domains: ["gmail.com", "googlemail.com"], imap: { host: "imap.gmail.com", port: 993 }, smtp: { host: "smtp.gmail.com", port: 465, tlsMode: "tls" }, appPassword: true, doc: "https://developers.google.com/workspace/gmail/imap/imap-smtp" },
  // Microsoft « POP, IMAP, and SMTP settings for Outlook.com »: outlook.office365.com 993 SSL/TLS; smtp-mail.outlook.com 587 STARTTLS.
  { id: "outlook", label: "Outlook.com / Hotmail", domains: ["outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com"], imap: { host: "outlook.office365.com", port: 993 }, smtp: { host: "smtp-mail.outlook.com", port: 587, tlsMode: "starttls" }, appPassword: false, doc: "https://support.microsoft.com/en-us/office/pop-imap-and-smtp-settings-for-outlook-com-d088b986-291d-42b8-9564-9c414e2aa040" },
  // Apple « iCloud Mail server settings »: imap.mail.me.com 993 SSL; smtp.mail.me.com 587 TLS/STARTTLS; app-specific password required.
  { id: "icloud", label: "iCloud Mail", domains: ["icloud.com", "me.com", "mac.com"], imap: { host: "imap.mail.me.com", port: 993 }, smtp: { host: "smtp.mail.me.com", port: 587, tlsMode: "starttls" }, appPassword: true, doc: "https://support.apple.com/en-us/102525" },
  // Yahoo SLN4075: imap.mail.yahoo.com 993 SSL; smtp.mail.yahoo.com 465 or 587 SSL/TLS; "Generate App Password".
  { id: "yahoo", label: "Yahoo Mail", domains: ["yahoo.com", "yahoo.fr", "ymail.com"], imap: { host: "imap.mail.yahoo.com", port: 993 }, smtp: { host: "smtp.mail.yahoo.com", port: 465, tlsMode: "tls" }, appPassword: true, doc: "https://help.yahoo.com/kb/SLN4075.html" },
  // Free article 609: imap.free.fr 993 SSL; smtp.free.fr 587 STARTTLS or 465, authentication on.
  { id: "free", label: "Free", domains: ["free.fr"], imap: { host: "imap.free.fr", port: 993 }, smtp: { host: "smtp.free.fr", port: 587, tlsMode: "starttls" }, appPassword: false, doc: "https://assistance.free.fr/articles/609" },
  // GMX « IMAP Server Data »: imap.gmx.com 993; mail.gmx.com 587 STARTTLS (IMAP access must be turned on in GMX first).
  { id: "gmx", label: "GMX", domains: ["gmx.com", "gmx.us"], imap: { host: "imap.gmx.com", port: 993 }, smtp: { host: "mail.gmx.com", port: 587, tlsMode: "starttls" }, appPassword: false, doc: "https://support.gmx.com/pop-imap/imap/server.html" },
  // Fastmail « Server names and ports »: imap.fastmail.com 993 SSL/TLS; smtp.fastmail.com 465 SSL/TLS; app password required.
  { id: "fastmail", label: "Fastmail", domains: ["fastmail.com", "fastmail.fm"], imap: { host: "imap.fastmail.com", port: 993 }, smtp: { host: "smtp.fastmail.com", port: 465, tlsMode: "tls" }, appPassword: true, doc: "https://www.fastmail.help/hc/en-us/articles/1500000278342-Server-names-and-ports" },
  // Zoho « IMAP Access » (personal accounts): imap.zoho.com 993 SSL; smtp.zoho.com 465 SSL or 587 TLS.
  { id: "zoho", label: "Zoho Mail", domains: ["zoho.com", "zohomail.com"], imap: { host: "imap.zoho.com", port: 993 }, smtp: { host: "smtp.zoho.com", port: 465, tlsMode: "tls" }, appPassword: false, doc: "https://www.zoho.com/mail/help/imap-access.html" },
];

/** The preset of an address's domain, or null (then the settings are typed by hand). */
export function presetFor(address: string): MailPreset | null {
  const m = /@([^@\s]+)$/.exec(String(address).trim().toLowerCase());
  if (!m) return null;
  return MAIL_PRESETS.find((p) => p.domains.includes(m[1])) ?? null;
}
export const presetById = (id: string) => MAIL_PRESETS.find((p) => p.id === id) ?? null;
