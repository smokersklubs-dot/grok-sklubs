import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { onTurnEvent } from "../agent/loop.js";
import { seal, unseal } from "../auth.js";
import { onApproved } from "../channelaccess.js";
import { answerApproval, ownerMessage, registerContactSink, strangerMessage } from "../channelrelay.js";
import { stopAllWork } from "../channelstatus.js";
import { chText } from "../channeltext.js";
import { storeBytes } from "../computer.js";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import { fetchProblem, guardedFetch } from "../net.js";
import { phonesWanted } from "../routinedelivery.js";
import { audit, bots, clip, now, users, type BotRecord } from "../store.js";
import { commandAnswer, privateApproval } from "../telegram.js";
import { voiceTextDeps } from "../telegramvoice.js";
import type { Attachment } from "../shared.js";
import { optOuts, phoneLog, START_WORDS, STOP_WORDS } from "./phonestore.js";
import { smsText } from "./sms.js";
import { TelephonyError, webhookUrl } from "./twilio.js";

/**
 * WhatsApp as a channel of a bot, through Meta's official WhatsApp Business Cloud API only (docs/TELEPHONIE.md) — never
 * an unofficial client or a scanned QR session, which break WhatsApp's terms and get numbers banned.
 *
 * Meta's rules, kept here (https://developers.facebook.com/docs/whatsapp/cloud-api, https://business.whatsapp.com/policy,
 * read 9 Dec 2026):
 *  - user-initiated first: a free-form reply only within 24 hours of the person's last message (the customer service
 *    window); outside it, only an approved template, and only to someone who opted in — here, only the OWNER, for
 *    notifications (the template the owner submitted to Meta, one {{1}} body variable);
 *  - a bot never starts a conversation with a third party: whatsapp_send only answers inside that person's window;
 *  - opt-out honoured at once (STOP, ARRET…), and the access code / owner approval of the other channels applies
 *    (channelrelay.ts): nobody but the owner and approved people reaches the bot;
 *  - webhooks: GET with hub.mode=subscribe, hub.verify_token, hub.challenge; POST signed X-Hub-Signature-256 =
 *    "sha256=" + HMAC-SHA256(app secret, raw body) (https://developers.facebook.com/docs/graph-api/webhooks/getting-started);
 *  - sending: POST /{phone-number-id}/messages (text, interactive "button" with up to 3 reply buttons of 20 characters,
 *    template); media: GET /{media-id} gives a short-lived url, fetched with the same token.
 * The owner's voice notes are written out with the account's speech-to-text, as on Telegram (telegramvoice.ts).
 * Tests use a fake Graph API (WHATSAPP_API_BASE).
 */
q.run(`CREATE TABLE IF NOT EXISTS whatsapp_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, hook_id TEXT NOT NULL UNIQUE, phone_number_id TEXT NOT NULL,
  waba_id TEXT NOT NULL DEFAULT '', display_number TEXT NOT NULL DEFAULT '', token_enc TEXT NOT NULL, app_secret_enc TEXT NOT NULL,
  verify_token TEXT NOT NULL, bot_id TEXT REFERENCES bots(id) ON DELETE SET NULL, owner_wa TEXT NOT NULL DEFAULT '',
  template_name TEXT NOT NULL DEFAULT '', template_lang TEXT NOT NULL DEFAULT '', notify INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS whatsapp_windows (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, wa_id TEXT NOT NULL,
  last_in_at INTEGER NOT NULL, PRIMARY KEY (user_id, wa_id))`);

export const WINDOW_MS = 24 * 60 * 60_000;
const graphBase = () => (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v23.0").replace(/\/+$/, "");

interface Row { user_id: string; hook_id: string; phone_number_id: string; waba_id: string; display_number: string; token_enc: string; app_secret_enc: string; verify_token: string; bot_id: string | null; owner_wa: string; template_name: string; template_lang: string; notify: number }
const rowOf = (userId: string) => q.get<Row>("SELECT * FROM whatsapp_accounts WHERE user_id = ?", userId);
const rowByHook = (hookId: string) => q.get<Row>("SELECT * FROM whatsapp_accounts WHERE hook_id = ?", hookId);

export interface WhatsAppView {
  connected: boolean; phoneNumberId: string; wabaId: string; displayNumber: string; botId: string | null; ownerNumber: string;
  templateName: string; templateLang: string; notify: boolean; hasToken: boolean; hasAppSecret: boolean; webhookUrl: string; verifyToken: string;
}
export function whatsappView(userId: string): WhatsAppView {
  const r = rowOf(userId);
  return {
    connected: !!r, phoneNumberId: r?.phone_number_id ?? "", wabaId: r?.waba_id ?? "", displayNumber: r?.display_number ?? "", botId: r?.bot_id ?? null,
    ownerNumber: r?.owner_wa ? `+${r.owner_wa}` : "", templateName: r?.template_name ?? "", templateLang: r?.template_lang ?? "", notify: r ? !!r.notify : true,
    hasToken: !!r, hasAppSecret: !!r, webhookUrl: r ? webhookUrl(`whatsapp/${r.hook_id}`) : "", verifyToken: r?.verify_token ?? "",
  };
}

const digits = (v: unknown) => String(v ?? "").replace(/[^\d]/g, "");
/** Saves the account (token and app secret sealed, never sent back; omitted: the saved ones are kept). */
export function saveWhatsApp(userId: string, b: Record<string, unknown>, botOwned: (botId: string) => boolean): WhatsAppView {
  const cur = rowOf(userId);
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const phoneNumberId = digits(b.phoneNumberId) || cur?.phone_number_id || "";
  const token = s(b.token) || null, appSecret = s(b.appSecret) || null;
  if (!/^\d{6,20}$/.test(phoneNumberId)) throw new TelephonyError(400, "Paste the Phone number ID shown in Meta's WhatsApp → API Setup page.");
  if (!token && !cur) throw new TelephonyError(400, "Paste the access token (a permanent token of a system user is best).");
  if (!appSecret && !cur) throw new TelephonyError(400, "Paste the app secret (App settings → Basic): it checks that messages really come from Meta.");
  if ((token && (token.length > 1000 || /\s/.test(token))) || (appSecret && !/^[0-9a-f]{16,64}$/i.test(appSecret))) throw new TelephonyError(400, "This token or app secret does not look right.");
  const owner = b.ownerNumber === undefined ? cur?.owner_wa ?? "" : digits(b.ownerNumber);
  if (owner && !/^[1-9]\d{6,14}$/.test(owner)) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
  const botId = b.botId === undefined ? cur?.bot_id ?? null : typeof b.botId === "string" && b.botId ? b.botId : null;
  if (botId && !botOwned(botId)) throw new TelephonyError(404, "This bot is not one of yours.");
  const templateName = b.templateName === undefined ? cur?.template_name ?? "" : s(b.templateName);
  if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) throw new TelephonyError(400, "A template name has lower-case letters, digits and _ only.");
  const templateLang = b.templateLang === undefined ? cur?.template_lang ?? "" : s(b.templateLang);
  if (templateLang && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLang)) throw new TelephonyError(400, "Write the template's language as Meta does, for example fr or en_US.");
  const notify = b.notify === undefined ? (cur ? cur.notify : 1) : b.notify === true ? 1 : 0;
  q.run(`INSERT INTO whatsapp_accounts (user_id, hook_id, phone_number_id, waba_id, display_number, token_enc, app_secret_enc, verify_token, bot_id, owner_wa, template_name, template_lang, notify, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET phone_number_id = excluded.phone_number_id, waba_id = excluded.waba_id,
    display_number = excluded.display_number, token_enc = excluded.token_enc, app_secret_enc = excluded.app_secret_enc, bot_id = excluded.bot_id, owner_wa = excluded.owner_wa,
    template_name = excluded.template_name, template_lang = excluded.template_lang, notify = excluded.notify, updated_at = excluded.updated_at`,
    userId, cur?.hook_id ?? randomBytes(12).toString("hex"), phoneNumberId, digits(b.wabaId) || cur?.waba_id || "", b.displayNumber === undefined ? cur?.display_number ?? "" : clip(s(b.displayNumber), 30),
    token ? seal(token) : cur!.token_enc, appSecret ? seal(appSecret) : cur!.app_secret_enc, cur?.verify_token ?? randomBytes(18).toString("base64url"), botId, owner, templateName, templateLang, notify, now());
  audit(userId, "apps", "WhatsApp Business account connected");
  return whatsappView(userId);
}
export const removeWhatsApp = (userId: string) => q.run("DELETE FROM whatsapp_accounts WHERE user_id = ?", userId).changes > 0;

// ── Windows ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const noteIn = (userId: string, waId: string, t = now()) => q.run("INSERT INTO whatsapp_windows (user_id, wa_id, last_in_at) VALUES (?, ?, ?) ON CONFLICT (user_id, wa_id) DO UPDATE SET last_in_at = MAX(last_in_at, excluded.last_in_at)", userId, waId, t);
/** Whether a free-form message may go to this person now (they wrote less than 24 hours ago). */
export const inWindow = (userId: string, waId: string, t = now()) => (q.get<{ last_in_at: number }>("SELECT last_in_at FROM whatsapp_windows WHERE user_id = ? AND wa_id = ?", userId, waId)?.last_in_at ?? 0) > t - WINDOW_MS;

// ── Graph API ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function graph<T>(r: Row, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const token = unseal(r.token_enc);
  if (!token) throw new TelephonyError(409, "The saved WhatsApp token can no longer be read: paste it again in Settings → Telephony.");
  try {
    const res = await guardedFetch(`${graphBase()}${path}`, { method, body: body ? JSON.stringify(body) : undefined, redirect: "error", signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) } });
    const j = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok || !j) throw new TelephonyError(502, `WhatsApp answered ${res.status}${j?.error?.message ? `: ${clip(j.error.message, 160)}` : ""}.`);
    return j;
  } catch (err) {
    if (err instanceof TelephonyError) throw err;
    throw new TelephonyError(502, fetchProblem(err) ?? "WhatsApp could not be reached. Try again in a moment.");
  }
}

type Out = { type: "text"; text: string } | { type: "buttons"; text: string; buttons: { id: string; title: string }[] } | { type: "template"; param: string };
/** Sends one message. Free-form (text, buttons) only inside the person's 24-hour window; a template otherwise (owner only). */
export async function sendWhatsApp(userId: string, botId: string | null, to: string, out: Out, kind = "message"): Promise<string> {
  const r = rowOf(userId);
  if (!r) throw new TelephonyError(409, "Connect WhatsApp first (Settings → Telephony).");
  if (optOuts.has(userId, "whatsapp", to)) throw new TelephonyError(409, "This person replied STOP: they receive nothing more from your bots.");
  if (out.type !== "template" && !inWindow(userId, to)) throw new TelephonyError(409, "WhatsApp only allows a free reply within 24 hours of the person's last message.");
  let payload: Record<string, unknown>;
  if (out.type === "text") payload = { type: "text", text: { body: clip(smsText(out.text), 4000), preview_url: false } };
  else if (out.type === "buttons") payload = { type: "interactive", interactive: { type: "button", body: { text: clip(smsText(out.text), 1000) }, action: { buttons: out.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } };
  else {
    if (to !== r.owner_wa) throw new TelephonyError(409, "Only your own number gets template messages: others must write first.");
    if (!r.template_name || !r.template_lang) throw new TelephonyError(409, "No approved template is set for notifications (Settings → Telephony).");
    payload = { type: "template", template: { name: r.template_name, language: { code: r.template_lang }, components: [{ type: "body", parameters: [{ type: "text", text: clip(smsText(out.param).replace(/\s+/g, " "), 900) }] }] } };
  }
  const id = phoneLog.add(userId, { botId, channel: "whatsapp", direction: "out", kind: out.type === "template" ? "template" : kind, peer: `+${to}`, line: r.display_number, status: "sending", purpose: clip(out.type === "template" ? out.param : out.text, 120) });
  try {
    const j = await graph<{ messages?: { id?: string }[] }>(r, "POST", `/${r.phone_number_id}/messages`, { messaging_product: "whatsapp", recipient_type: "individual", to, ...payload });
    const mid = j.messages?.[0]?.id ?? "";
    phoneLog.update(id, { status: "sent", sid: mid });
    return mid;
  } catch (err) { phoneLog.update(id, { status: "failed" }); throw err; }
}

/** A text to the owner: free-form inside their window, else the notification template (when set). */
async function toOwner(r: Row, botId: string | null, text: string, buttons?: { id: string; title: string }[]) {
  if (!r.owner_wa) return;
  if (inWindow(r.user_id, r.owner_wa)) await sendWhatsApp(r.user_id, botId, r.owner_wa, buttons ? { type: "buttons", text, buttons } : { type: "text", text });
  else if (r.notify && r.template_name) await sendWhatsApp(r.user_id, botId, r.owner_wa, { type: "template", param: text });
}

// ── Webhook ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** GET: Meta's subscription check. Returns the challenge to echo, or null (403). */
export function verifyWebhook(hookId: string, query: Record<string, string | undefined>): string | null {
  const r = rowByHook(hookId);
  if (!r || query["hub.mode"] !== "subscribe" || !query["hub.verify_token"]) return null;
  const a = Buffer.from(query["hub.verify_token"]), b = Buffer.from(r.verify_token);
  return a.length === b.length && timingSafeEqual(a, b) ? String(query["hub.challenge"] ?? "") : null;
}
/** POST: whether the raw body carries Meta's signature for this account. */
export function signedByMeta(hookId: string, raw: string, header: string | undefined): boolean {
  const r = rowByHook(hookId);
  const secret = r ? unseal(r.app_secret_enc) : null;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

interface WaMessage { from?: string; id?: string; type?: string; text?: { body?: string }; audio?: { id?: string; mime_type?: string; voice?: boolean }; interactive?: { type?: string; button_reply?: { id?: string; title?: string } }; button?: { payload?: string; text?: string }; image?: unknown; document?: unknown; video?: unknown }
interface WaValue { messages?: WaMessage[]; contacts?: { wa_id?: string; profile?: { name?: string } }[] }

/** Downloads a media of a message (the owner's voice note). */
async function media(r: Row, mediaId: string): Promise<Buffer | null> {
  if (!/^\d{1,30}$/.test(mediaId)) return null;
  const meta = await graph<{ url?: string; file_size?: number }>(r, "GET", `/${mediaId}`);
  if (!meta.url || (meta.file_size ?? 0) > 16 * 1024 * 1024) return null;
  const token = unseal(r.token_enc);
  const res = await guardedFetch(meta.url, { headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!res.ok) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length > 16 * 1024 * 1024 ? null : bytes;
}

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};

/** A signed webhook POST (already checked). Processes each message; never throws. */
export async function whatsappInbound(hookId: string, payload: unknown): Promise<void> {
  const r = rowByHook(hookId);
  if (!r) return;
  const values = ((payload as { entry?: { changes?: { value?: WaValue }[] }[] })?.entry ?? []).flatMap((e) => (e.changes ?? []).map((c) => c.value ?? {}));
  for (const v of values) {
    for (const m of v.messages ?? []) {
      try { await one(r, m, v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? ""); } catch (err) { console.error("[whatsapp]", (err as Error).message); }
    }
  }
}

async function one(r: Row, m: WaMessage, profileName: string) {
  const from = digits(m.from);
  if (!from) return;
  const userId = r.user_id;
  const loc = users.localeOf(userId);
  noteIn(userId, from);
  const text = String(m.text?.body ?? m.button?.text ?? "").trim();
  phoneLog.add(userId, { botId: r.bot_id, channel: "whatsapp", direction: "in", kind: m.type ?? "message", peer: `+${from}`, line: r.display_number, status: "received", sid: m.id, purpose: clip(text || `(${m.type ?? "?"})`, 120) });
  const word = text.toLowerCase().replace(/[.!]+$/, "");
  if (STOP_WORDS.has(word)) { optOuts.add(userId, "whatsapp", from); audit(userId, "channel", `WhatsApp opt-out (STOP) from +${from}`); return; }
  if (START_WORDS.has(word) && optOuts.has(userId, "whatsapp", from)) { optOuts.remove(userId, "whatsapp", from); return; }
  const bot = r.bot_id ? bots.byId(r.bot_id) : null;
  if (!bot || bot.kind !== "agent" || bot.userId !== userId) return;
  const reply = (t: string) => sendWhatsApp(userId, bot.id, from, { type: "text", text: t }, "reply").catch((err) => console.error("[whatsapp reply]", (err as Error).message));
  if (from !== r.owner_wa) {
    // The bot's library is its owner's: a file or a voice note from someone else is not stored.
    await strangerMessage(bot, "whatsapp", { id: from, name: profileName || `+${from}`, replyTo: from }, text, !!(m.audio || m.image || m.document || m.video), reply);
    return;
  }
  // The owner: an approval button, a command, a voice note, or a message to the bot.
  const button = m.interactive?.button_reply?.id ?? "";
  const ap = /^apr:(allow|deny):([\w-]{1,80})$/.exec(button);
  if (ap) { void reply(answerApproval(bot, ap[2], ap[1] === "allow", "WhatsApp", privateApproval)); return; }
  const cmd = /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); void reply(commandAnswer(bot, COMMANDS[cmd])); audit(userId, "channel", `${bot.name}: WhatsApp !${cmd}`, bot.id); return; }
  const attachments: Attachment[] = [];
  let said = text;
  if (m.audio?.id) {
    const bytes = await media(r, m.audio.id).catch(() => null);
    if (bytes) {
      const file = { ...storeBytes(bot.id, "uploads", `whatsapp-voice-${Date.now()}.ogg`, bytes), mime: m.audio.mime_type || "audio/ogg" };
      attachments.push(file);
      said = (await voiceNote(bot, file.path)) ?? chText(loc, "(voice message)");
    } else void reply(chText(loc, "I could not get this file. Try again, or send it from the app."));
  }
  if (!said && !attachments.length) return;
  const sent = ownerMessage(bot, "whatsapp", said, attachments, { text: async (t) => { await reply(t); } });
  if (sent.paused) void reply(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
}

/** The owner's voice note written out with the account's speech-to-text (as Telegram's, telegramvoice.ts). */
async function voiceNote(bot: BotRecord, rel: string): Promise<string | null> {
  try {
    const stt = voiceTextDeps.stt(bot);
    const wav = stt ? await voiceTextDeps.decode(bot, rel) : null;
    const text = stt && wav ? (await stt(wav, AbortSignal.timeout(45_000))).trim() : "";
    return text ? `🎤 ${clip(text, 4000)}` : null;
  } catch { return null; }
}

/** The WhatsApp side of the channel registry and the owner's notifications. Called once at start. */
export function startWhatsApp() {
  registerContactSink("whatsapp", (bot, c) => {
    const r = rowOf(bot.userId);
    if (!r || r.bot_id !== bot.id || !c.replyTo) return null;
    return { text: async (t) => { await sendWhatsApp(bot.userId, bot.id, c.replyTo!, { type: "text", text: t }, "reply").catch((err) => console.error("[whatsapp contact]", (err as Error).message)); } };
  });
  onApproved("whatsapp", (bot, c) => { if (c.replyTo) void sendWhatsApp(bot.userId, bot.id, c.replyTo, { type: "text", text: chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name }) }).catch(() => {}); });
  // What a bot waits for (with « Oui » / « Non » buttons when WhatsApp may answer it) and what it says on its own.
  onTurnEvent((e) => {
    const r = rowOf(e.bot.userId);
    if (!r || !r.owner_wa || !r.notify) return;
    if (e.type === "reply" && !phonesWanted(e.runId)) return;
    const loc = users.localeOf(e.bot.userId);
    if (e.type === "waiting") {
      const answerable = !!e.approvalId && !privateApproval(e.tool ?? "");
      const text = `⏳ ${e.bot.name}: ${e.text}${e.approvalId && !answerable ? `\n${tr(loc, "🔒 Answer in the app.")}` : ""}`;
      void toOwner(r, e.bot.id, text, answerable ? [{ id: `apr:allow:${e.approvalId}`, title: tr(loc, "✅ Yes") }, { id: `apr:deny:${e.approvalId}`, title: tr(loc, "❌ No") }] : undefined).catch((err) => console.error("[whatsapp notify]", (err as Error).message));
      return;
    }
    if (r.bot_id === e.bot.id || !r.bot_id) void toOwner(r, e.bot.id, `${e.bot.name}: ${e.text}`).catch((err) => console.error("[whatsapp notify]", (err as Error).message));
  });
}
