import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { onTurnEvent } from "../agent/loop.js";
import { newLinkCode, onApproved } from "../channelaccess.js";
import { answerApproval, ownerMessage, ownerWindowOf, registerContactSink, strangerMessage } from "../channelrelay.js";
import { stopAllWork } from "../channelstatus.js";
import { channelStore } from "../channelstore.js";
import { chText } from "../channeltext.js";
import type { WhatsappCloudChannelStatus } from "../channeltypes.js";
import { storeBytes } from "../computer.js";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import { fetchProblem, guardedFetch } from "../net.js"; import { firstBytes } from "../textdecode.js";
import { phonesWanted } from "../routinedelivery.js";
import { audit, bots, clip, now, users, type BotRecord } from "../store.js";
import { commandAnswer, onlyInApp, privateApproval } from "../telegram.js";
import { voiceTextDeps } from "../telegramvoice.js";
import type { Attachment } from "../shared.js";
import { optOuts, phoneLog, START_WORDS, STOP_WORDS } from "./phonestore.js";
import { smsText } from "./twiliochannel.js";
import { TelephonyError, webhookUrl } from "./twilio.js";

/**
 * « WhatsApp Business (API officielle) »: a bot's channel through Meta's official WhatsApp Business Cloud API
 * (docs/TELEPHONIE.md), kind "whatsapp_cloud" in `bot_channels` (channelstore.ts). It sits NEXT TO the linked-device
 * WhatsApp channel (whatsapp.ts, a dedicated number paired by QR), which stays as it is: this one needs the owner's Meta
 * app, a WhatsApp Business Account and a business number, and is the one Meta's terms allow for automated messages.
 *
 * Meta's rules, kept here (https://developers.facebook.com/docs/whatsapp/cloud-api, https://business.whatsapp.com/policy,
 * read 9 Dec 2026, checked again 17 Dec 2026):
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
 * The owner links their own WhatsApp by sending the link code shown on the screen (Meta authenticates the sender, so after
 * that their messages are theirs: approvals with « Oui » / « Non » buttons, voice notes written out as on Telegram).
 * Tests use a fake Graph API (WHATSAPP_API_BASE).
 */

type Secret = { token: string; appSecret: string };
export interface Info {
  phoneNumberId: string; wabaId: string; displayNumber: string; hookId: string; verifyToken: string; verified: boolean;
  ownerWa: string | null; linkCode: string | null; templateName: string; templateLang: string; error: string | null;
}
type Loaded = { secret: Secret; info: Info };

export const WINDOW_MS = 24 * 60 * 60_000;
const graphBase = () => (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v23.0").replace(/(?<!\/)\/+$/, "");
const load = (botId: string) => channelStore.get<Secret, Info>(botId, "whatsapp_cloud");
const infoOf = (botId: string) => channelStore.info<Info>(botId, "whatsapp_cloud");
const patchInfo = (botId: string, change: Partial<Info>) => channelStore.patch<Info>(botId, "whatsapp_cloud", (cur) => ({ ...cur, ...change }));
/** The bot whose WhatsApp Business webhook this is (the hook id in the Callback URL is random, per channel). */
function botOfHook(hookId: string): string | null {
  if (!/^[0-9a-f]{24}$/.test(hookId)) return null;
  for (const id of channelStore.botsWith("whatsapp_cloud")) if (infoOf(id)?.hookId === hookId) return id;
  return null;
}
const digits = (v: unknown) => String(v ?? "").replace(/[^\d]/g, "");

async function graph<T>(token: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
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

export const whatsappCloud = {
  status(bot: BotRecord): WhatsappCloudChannelStatus {
    const i = infoOf(bot.id);
    return {
      connected: !!i, phoneNumberId: i?.phoneNumberId ?? null, displayNumber: i?.displayNumber || null, linked: !!i?.ownerWa, linkCode: i && !i.ownerWa ? i.linkCode : null,
      callbackUrl: i ? webhookUrl(`whatsapp-cloud/${i.hookId}`) : null, verifyToken: i?.verifyToken ?? null, verified: !!i?.verified,
      templateName: i?.templateName ?? "", templateLang: i?.templateLang ?? "", error: i?.error ?? null,
    };
  },
  /** Checks the token with Meta (the number's display name), seals token and app secret; omitted ones keep the saved ones. */
  async connect(bot: BotRecord, b: Record<string, unknown>): Promise<WhatsappCloudChannelStatus> {
    const cur = load(bot.id);
    const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const phoneNumberId = digits(b.phoneNumberId) || cur?.info.phoneNumberId || "";
    const token = s(b.token) || cur?.secret.token || "", appSecret = s(b.appSecret) || cur?.secret.appSecret || "";
    if (!/^\d{6,20}$/.test(phoneNumberId)) throw new TelephonyError(400, "Paste the Phone number ID shown in Meta's WhatsApp → API Setup page.");
    if (!token) throw new TelephonyError(400, "Paste the access token (a permanent token of a system user is best).");
    if (!appSecret) throw new TelephonyError(400, "Paste the app secret (App settings → Basic): it checks that messages really come from Meta.");
    if (token.length > 1000 || /\s/.test(token) || !/^[0-9a-f]{16,64}$/i.test(appSecret)) throw new TelephonyError(400, "This token or app secret does not look right.");
    const templateName = b.templateName === undefined ? cur?.info.templateName ?? "" : s(b.templateName);
    if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) throw new TelephonyError(400, "A template name has lower-case letters, digits and _ only.");
    const templateLang = b.templateLang === undefined ? cur?.info.templateLang ?? "" : s(b.templateLang);
    if (templateLang && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLang)) throw new TelephonyError(400, "Write the template's language as Meta does, for example fr or en_US.");
    const meta = await graph<{ display_phone_number?: string; verified_name?: string }>(token, "GET", `/${phoneNumberId}?fields=display_phone_number,verified_name`);
    const same = cur && cur.info.phoneNumberId === phoneNumberId ? cur.info : null;
    channelStore.set(bot.id, "whatsapp_cloud", { token, appSecret } satisfies Secret, {
      phoneNumberId, wabaId: digits(b.wabaId) || same?.wabaId || "", displayNumber: clip(String(meta.display_phone_number ?? ""), 30),
      hookId: same?.hookId ?? randomBytes(12).toString("hex"), verifyToken: same?.verifyToken ?? randomBytes(18).toString("base64url"), verified: !!same?.verified,
      ownerWa: same?.ownerWa ?? null, linkCode: same?.ownerWa ? null : same?.linkCode ?? newLinkCode(), templateName, templateLang, error: null,
    } satisfies Info);
    audit(bot.userId, "channel", `${bot.name}: WhatsApp Business (Cloud API) connected`, bot.id);
    return whatsappCloud.status(bot);
  },
  disconnect(bot: BotRecord) {
    channelStore.remove(bot.id, "whatsapp_cloud");
    q.run("DELETE FROM whatsapp_cloud_windows WHERE bot_id = ?", bot.id);
    audit(bot.userId, "channel", `${bot.name}: WhatsApp Business (Cloud API) disconnected`, bot.id);
  },
};

// ── Windows ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const noteIn = (botId: string, waId: string, t = now()) => q.run("INSERT INTO whatsapp_cloud_windows (bot_id, wa_id, last_in_at) VALUES (?, ?, ?) ON CONFLICT (bot_id, wa_id) DO UPDATE SET last_in_at = MAX(last_in_at, excluded.last_in_at)", botId, waId, t);
/** Whether a free-form message may go to this person now (they wrote to this bot less than 24 hours ago). */
export const inWindow = (botId: string, waId: string, t = now()) => (q.get<{ last_in_at: number }>("SELECT last_in_at FROM whatsapp_cloud_windows WHERE bot_id = ? AND wa_id = ?", botId, waId)?.last_in_at ?? 0) > t - WINDOW_MS;

type Out = { type: "text"; text: string } | { type: "buttons"; text: string; buttons: { id: string; title: string }[] } | { type: "template"; param: string };
/** Sends one message from the bot's number. Free-form (text, buttons) only inside the person's 24-hour window; a template otherwise (owner only). */
export async function sendWhatsAppCloud(botId: string, to: string, out: Out, kind = "message"): Promise<string> {
  const c = load(botId), bot = bots.byId(botId);
  if (!c || !bot) throw new TelephonyError(409, "Connect WhatsApp Business first (Bot settings → Channels).");
  const userId = bot.userId;
  if (optOuts.has(userId, "whatsapp_cloud", to)) throw new TelephonyError(409, "This person replied STOP: they receive nothing more from your bots.");
  if (out.type !== "template" && !inWindow(botId, to)) throw new TelephonyError(409, "WhatsApp only allows a free reply within 24 hours of the person's last message.");
  let payload: Record<string, unknown>;
  if (out.type === "text") payload = { type: "text", text: { body: clip(smsText(out.text), 4000), preview_url: false } };
  else if (out.type === "buttons") payload = { type: "interactive", interactive: { type: "button", body: { text: clip(smsText(out.text), 1000) }, action: { buttons: out.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } };
  else {
    if (to !== c.info.ownerWa) throw new TelephonyError(409, "Only your own number gets template messages: others must write first.");
    if (!c.info.templateName || !c.info.templateLang) throw new TelephonyError(409, "No approved template is set for notifications (Bot settings → Channels).");
    payload = { type: "template", template: { name: c.info.templateName, language: { code: c.info.templateLang }, components: [{ type: "body", parameters: [{ type: "text", text: clip(smsText(out.param).replace(/\s+/g, " "), 900) }] }] } };
  }
  const id = phoneLog.add(userId, { botId, channel: "whatsapp_cloud", direction: "out", kind: out.type === "template" ? "template" : kind, peer: `+${to}`, line: c.info.displayNumber, status: "sending", purpose: clip(out.type === "template" ? out.param : out.text, 120) });
  try {
    const j = await graph<{ messages?: { id?: string }[] }>(c.secret.token, "POST", `/${c.info.phoneNumberId}/messages`, { messaging_product: "whatsapp", recipient_type: "individual", to, ...payload });
    const mid = j.messages?.[0]?.id ?? "";
    phoneLog.update(id, { status: "sent", sid: mid });
    return mid;
  } catch (err) { phoneLog.update(id, { status: "failed" }); throw err; }
}

/** A text to the owner: free-form inside their window, else the notification template (when set). */
async function toOwner(botId: string, text: string, buttons?: { id: string; title: string }[]) {
  const i = infoOf(botId);
  if (!i?.ownerWa) return;
  if (inWindow(botId, i.ownerWa)) await sendWhatsAppCloud(botId, i.ownerWa, buttons ? { type: "buttons", text, buttons } : { type: "text", text });
  else if (i.templateName && i.templateLang) await sendWhatsAppCloud(botId, i.ownerWa, { type: "template", param: text });
}

// ── Webhook ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** GET: Meta's subscription check. Returns the challenge to echo, or null (403). Changes nothing but the "verified" mark. */
export function verifyWebhook(hookId: string, query: Record<string, string | undefined>): string | null {
  const botId = botOfHook(hookId);
  const i = botId ? infoOf(botId) : null;
  if (!botId || !i || query["hub.mode"] !== "subscribe" || !query["hub.verify_token"]) return null;
  const a = Buffer.from(query["hub.verify_token"]), b = Buffer.from(i.verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (!i.verified) patchInfo(botId, { verified: true });
  return String(query["hub.challenge"] ?? "");
}
/** POST: whether the raw body carries Meta's signature for this channel's app secret. */
export function signedByMeta(hookId: string, raw: string, header: string | undefined): boolean {
  const botId = botOfHook(hookId);
  const secret = botId ? load(botId)?.secret.appSecret : null;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

interface WaMessage { from?: string; id?: string; type?: string; text?: { body?: string }; audio?: { id?: string; mime_type?: string; voice?: boolean }; interactive?: { type?: string; button_reply?: { id?: string; title?: string } }; button?: { payload?: string; text?: string }; image?: unknown; document?: unknown; video?: unknown }
interface WaValue { metadata?: { phone_number_id?: string }; messages?: WaMessage[]; contacts?: { wa_id?: string; profile?: { name?: string } }[] }

/** Downloads a media of a message (the owner's voice note). */
async function media(token: string, mediaId: string): Promise<Buffer | null> {
  if (!/^\d{1,30}$/.test(mediaId)) return null;
  const meta = await graph<{ url?: string; file_size?: number }>(token, "GET", `/${mediaId}`);
  if (!meta.url || (meta.file_size ?? 0) > 16 * 1024 * 1024) return null;
  const res = await guardedFetch(meta.url, { headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!res.ok) return null;
  const bytes = await firstBytes(res, 16 * 1024 * 1024 + 1);
  return bytes.length > 16 * 1024 * 1024 ? null : bytes;
}

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};

/** A signed webhook POST (already checked). Processes each message for this channel's number; never throws. */
export async function whatsappCloudInbound(hookId: string, payload: unknown): Promise<void> {
  const botId = botOfHook(hookId);
  const c = botId ? load(botId) : null;
  if (!botId || !c) return;
  const values = ((payload as { entry?: { changes?: { value?: WaValue }[] }[] })?.entry ?? []).flatMap((e) => (e.changes ?? []).map((ch) => ch.value ?? {}));
  for (const v of values) {
    // A Meta app can serve several numbers: only this channel's number counts here.
    if (v.metadata?.phone_number_id && v.metadata.phone_number_id !== c.info.phoneNumberId) continue;
    for (const m of v.messages ?? []) {
      try { await one(botId, m, v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name ?? ""); } catch (err) { console.error("[whatsapp cloud]", (err as Error).message); }
    }
  }
}

async function one(botId: string, m: WaMessage, profileName: string) {
  const from = digits(m.from);
  const bot = bots.byId(botId), c = load(botId);
  if (!from || !bot || !c || bot.kind !== "agent") return;
  const userId = bot.userId;
  const loc = users.localeOf(userId);
  noteIn(botId, from);
  const text = String(m.text?.body ?? m.button?.text ?? "").trim();
  phoneLog.add(userId, { botId, channel: "whatsapp_cloud", direction: "in", kind: m.type ?? "message", peer: `+${from}`, line: c.info.displayNumber, status: "received", sid: m.id, purpose: clip(text || `(${m.type ?? "?"})`, 120) });
  const word = text.toLowerCase().replace(/(?<![.!])[.!]+$/, "");
  if (STOP_WORDS.has(word)) { optOuts.add(userId, "whatsapp_cloud", from); audit(userId, "channel", `WhatsApp Business opt-out (STOP) from +${from}`); return; }
  if (START_WORDS.has(word) && optOuts.has(userId, "whatsapp_cloud", from)) { optOuts.remove(userId, "whatsapp_cloud", from); return; }
  const reply = (t: string) => sendWhatsAppCloud(botId, from, { type: "text", text: t }, "reply").catch((err) => console.error("[whatsapp cloud reply]", (err as Error).message));
  if (!c.info.ownerWa) {
    if (c.info.linkCode && text.replace(/^[!/]?start\s+/i, "").trim().toUpperCase() === c.info.linkCode) {
      patchInfo(botId, { ownerWa: from, linkCode: null });
      audit(userId, "channel", `${bot.name}: WhatsApp Business linked`, botId);
      void reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
      return;
    }
  }
  if (from !== c.info.ownerWa) {
    // The bot's library is its owner's: a file or a voice note from someone else is not stored.
    await strangerMessage(bot, "whatsapp_cloud", { id: from, name: profileName || `+${from}`, replyTo: from }, text, !!(m.audio || m.image || m.document || m.video), reply);
    return;
  }
  // The owner: an approval button, a command, a voice note, or a message to the bot.
  const button = m.interactive?.button_reply?.id ?? "";
  const ap = /^apr:(allow|deny):([\w-]{1,80})$/.exec(button);
  if (ap) { void reply(answerApproval(bot, ap[2], ap[1] === "allow", "WhatsApp Business", privateApproval)); return; }
  const cmd = /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); void reply(commandAnswer(bot, COMMANDS[cmd])); audit(userId, "channel", `${bot.name}: WhatsApp Business !${cmd}`, bot.id); return; }
  const attachments: Attachment[] = [];
  let said = text;
  if (m.audio?.id) {
    const bytes = await media(c.secret.token, m.audio.id).catch(() => null);
    if (bytes) {
      const file = { ...storeBytes(bot.id, "uploads", `whatsapp-voice-${Date.now()}.ogg`, bytes), mime: m.audio.mime_type || "audio/ogg" };
      attachments.push(file);
      said = (await voiceNote(bot, file.path)) ?? chText(loc, "(voice message)");
    } else void reply(chText(loc, "I could not get this file. Try again, or send it from the app."));
  }
  if (!said && !attachments.length) return;
  const sent = ownerMessage(bot, "whatsapp_cloud", said, attachments, { text: async (t) => { await reply(t); } });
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

/** The WhatsApp Business side of the channel registry and the owner's notifications. Called once at start. */
export function startWhatsAppCloud() {
  registerContactSink("whatsapp_cloud", (bot, c) => {
    if (!load(bot.id) || !c.replyTo) return null;
    return { text: async (t) => { await sendWhatsAppCloud(bot.id, c.replyTo!, { type: "text", text: t }, "reply").catch((err) => console.error("[whatsapp cloud contact]", (err as Error).message)); } };
  });
  onApproved("whatsapp_cloud", (bot, c) => { if (c.replyTo) void sendWhatsAppCloud(bot.id, c.replyTo, { type: "text", text: chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name }) }).catch(() => {}); });
  // What this bot waits for (with « Oui » / « Non » buttons when WhatsApp may answer it) and what it says on its own.
  onTurnEvent((e) => {
    const i = infoOf(e.bot.id);
    if (!i?.ownerWa) return;
    if (e.type === "reply" && ownerWindowOf(e.bot.id) === "whatsapp_cloud") return;
    if (e.type === "reply" && !phonesWanted(e.runId)) return;
    const loc = users.localeOf(e.bot.userId);
    if (e.type === "waiting") {
      const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
      const text = `⏳ ${e.text}${e.approvalId && !answerable ? `\n${tr(loc, "🔒 Answer in the app.")}` : ""}`;
      void toOwner(e.bot.id, text, answerable ? [{ id: `apr:allow:${e.approvalId}`, title: tr(loc, "✅ Yes") }, { id: `apr:deny:${e.approvalId}`, title: tr(loc, "❌ No") }] : undefined).catch((err) => console.error("[whatsapp cloud notify]", (err as Error).message));
      return;
    }
    void toOwner(e.bot.id, e.text).catch((err) => console.error("[whatsapp cloud notify]", (err as Error).message));
  });
}
