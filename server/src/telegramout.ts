/**
 * What Sklubot sends to Telegram beyond plain text (OpenClaw I1 / I14 / A40, Hermes line 90, Nightly l. 177 / 179,
 * nod row 68 — our own code):
 *
 *  - Formatting: a reply written in Markdown goes out with parse_mode "HTML" (chatformat.ts toTelegramHtml). If Telegram
 *    refuses the formatting (HTTP 400, "can't parse entities" — https://core.telegram.org/bots/api#formatting-options),
 *    the same part is sent again as plain text with the Markdown symbols removed: a reply is never lost to formatting.
 *  - Live reply: while the bot writes its answer to a message that came from Telegram, one message shows the text as it
 *    grows and is edited in place (editMessageText, https://core.telegram.org/bots/api#editmessagetext) at most once
 *    every LIVE_EDIT_MS (Telegram allows about one message a second in a chat: https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this);
 *    a 429 makes it wait the retry_after it gives. When the reply is finished, that same message becomes the final,
 *    formatted reply (and the rest of a long reply follows as new messages). Short replies (under LIVE_MIN_CHARS) are not
 *    shown live: they arrive whole, as before.
 *  - Forum topics: a message from a topic of a forum supergroup carries message_thread_id; the reply, "typing…" and the
 *    live message go back to that same topic (sendMessage / sendChatAction message_thread_id,
 *    https://core.telegram.org/bots/api#sendmessage, Message.message_thread_id / is_topic_message).
 *  - Shared contacts and locations (Message.contact, Message.location, Message.venue —
 *    https://core.telegram.org/bots/api#contact, #location, #venue) reach the bot as a short text message.
 *  - Images written in Markdown (`![alt](https://…)`) are sent as photos by address (sendPhoto with an HTTP URL:
 *    "pass an HTTP URL as a String for Telegram to get a photo from the Internet").
 */
import { subscribe } from "./bus.js";
import { markdownImages, plainText, toTelegramHtml } from "./chatformat.js";
import { tgText } from "./telegramplus.js";
import type { Locale, Row } from "./shared.js";

export type TgCall = <T>(token: string, method: string, body?: Record<string, unknown>) => Promise<T>;
type TgError = Error & { status?: number; retryAfter?: number };

export const LIVE_EDIT_MS = 1500;
export const LIVE_MIN_CHARS = 80;
/** A part longer than this once formatted is sent plain (Telegram's limit is 4096 characters of text). */
const TG_MAX = 4096;
const LIVE_SHOW = 3900;
const LIVE_TTL_MS = 15 * 60_000;

/** Telegram refused the formatting (not the message): worth sending the same words as plain text. */
export const formattingRefused = (err: unknown) => (err as TgError)?.status === 400 && /entit|tag|parse/i.test(String((err as Error)?.message ?? ""));

/**
 * One part of a reply, formatted; plain text when Telegram refuses the formatting. `method` is sendMessage (body has
 * chat_id…) or editMessageText (body has chat_id and message_id).
 */
export async function sendPart<T>(call: TgCall, token: string, method: "sendMessage" | "editMessageText", body: Record<string, unknown>, md: string): Promise<T> {
  const html = toTelegramHtml(md);
  const formatted = html !== md.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // No Markdown in it: the words go as they are, as before.
  if (!formatted) return call<T>(token, method, { ...body, text: md.slice(0, TG_MAX) });
  if (html.length <= TG_MAX) {
    try { return await call<T>(token, method, { ...body, text: html, parse_mode: "HTML" }); } catch (err) { if (!formattingRefused(err)) throw err; }
  }
  return call<T>(token, method, { ...body, text: plainText(md).slice(0, TG_MAX) });
}

/** The images of a reply, sent as photos by address after its text (each on its own; a refused one is skipped). */
export async function sendImages(call: TgCall, token: string, chatId: string, images: { alt: string; url: string }[], topic?: number) {
  for (const img of images) await call(token, "sendPhoto", { chat_id: chatId, photo: img.url, ...(img.alt ? { caption: img.alt.slice(0, 1024) } : {}), ...(topic ? { message_thread_id: topic } : {}) }).catch(() => {});
}
export { markdownImages };

// ── Forum topics ─────────────────────────────────────────────────────────────────────────────────────────────────
/** The topic a group's last call came from (bot:chat → message_thread_id), so the reply goes back to it. */
const topics = new Map<string, number>();
export function noteTopic(botId: string, chatId: string, m: { message_thread_id?: number; is_topic_message?: boolean }) {
  const key = `${botId}:${chatId}`;
  if (m.is_topic_message && typeof m.message_thread_id === "number") topics.set(key, m.message_thread_id); else topics.delete(key);
  if (topics.size > 5000) topics.delete(topics.keys().next().value!);
}
export const topicOf = (botId: string, chatId: string) => topics.get(`${botId}:${chatId}`);
export const inTopic = (topic: number | undefined) => (topic ? { message_thread_id: topic } : {});

// ── Shared contacts and locations ────────────────────────────────────────────────────────────────────────────────
export interface TgShared {
  contact?: { phone_number?: string; first_name?: string; last_name?: string; user_id?: number; vcard?: string };
  location?: { latitude?: number; longitude?: number; horizontal_accuracy?: number; live_period?: number };
  venue?: { location?: { latitude?: number; longitude?: number }; title?: string; address?: string };
}
const coord = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : null);
/** The words a shared contact, place or location becomes for the bot; null when the message holds none. */
export function sharedText(m: TgShared, locale: Locale | undefined): string | null {
  if (m.contact?.phone_number) {
    const name = [m.contact.first_name, m.contact.last_name].filter(Boolean).join(" ").slice(0, 120);
    return tgText(locale, "📇 Contact shared: {name}, {phone}", { name: name || "?", phone: String(m.contact.phone_number).slice(0, 40) });
  }
  const loc = m.venue?.location ?? m.location;
  const lat = coord(loc?.latitude), lon = coord(loc?.longitude);
  if (lat === null || lon === null) return null;
  const map = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  if (m.venue) return tgText(locale, "📍 Place shared: {title}, {address} ({lat}, {lon}) {map}", { title: String(m.venue.title ?? "").slice(0, 120), address: String(m.venue.address ?? "").slice(0, 200), lat, lon, map });
  return tgText(locale, m.location?.live_period ? "📍 Live location shared: {lat}, {lon} {map}" : "📍 Location shared: {lat}, {lon} {map}", { lat, lon, map });
}

// ── Live reply ───────────────────────────────────────────────────────────────────────────────────────────────────
interface Draft { call: TgCall; token: string; chatId: string; messageId: number | null; shown: string; latest: string; nextAt: number; armedAt: number; busy: Promise<void> | null; timer: NodeJS.Timeout | null }
const drafts = new Map<string, Draft>();
const watched = new Set<string>();

/** The owner wrote from Telegram: their reply may show live in this chat. */
export function armLive(bot: { id: string; userId: string }, call: TgCall, token: string, chatId: string) {
  const old = drafts.get(bot.id);
  if (old?.timer) clearTimeout(old.timer);
  drafts.set(bot.id, { call, token, chatId, messageId: null, shown: "", latest: "", nextAt: 0, armedAt: Date.now(), busy: null, timer: null });
  if (watched.has(bot.userId)) return;
  watched.add(bot.userId);
  subscribe(bot.userId, (e) => { if (e.type === "rows") for (const r of e.rows) liveRow(e.botId, r); });
}

/** One row of a bot's conversation: a reply being written in the main chat moves the live message. */
export function liveRow(botId: string, r: Row) {
  const d = drafts.get(botId);
  if (!d || r.thread || r.body.kind !== "message" || r.body.role !== "assistant" || !r.body.streaming) return;
  if (Date.now() - d.armedAt > LIVE_TTL_MS) { drafts.delete(botId); return; }
  d.latest = r.body.text;
  push(botId, d);
}

const clipLive = (t: string) => (t.length > LIVE_SHOW ? `${t.slice(0, LIVE_SHOW)}…` : `${t} …`);
function push(botId: string, d: Draft) {
  if (d.busy || d.latest.trim().length < LIVE_MIN_CHARS || d.latest === d.shown) return;
  const wait = d.nextAt - Date.now();
  if (wait > 0) { if (!d.timer) { d.timer = setTimeout(() => { d.timer = null; push(botId, d); }, wait); d.timer.unref?.(); } return; }
  const text = d.latest;
  const done = (ok: boolean, err?: unknown) => {
    d.busy = null;
    if (ok) d.shown = text;
    const retry = (err as TgError)?.retryAfter;
    d.nextAt = Date.now() + (retry ? retry * 1000 : LIVE_EDIT_MS);
    if (drafts.get(botId) === d) push(botId, d);
  };
  // While it is being written the text goes plain (half a Markdown mark would be refused); the final edit formats it.
  const go = d.messageId === null
    ? d.call<{ message_id: number }>(d.token, "sendMessage", { chat_id: d.chatId, text: clipLive(text) }).then((m) => { d.messageId = m?.message_id ?? null; })
    : d.call(d.token, "editMessageText", { chat_id: d.chatId, message_id: d.messageId, text: clipLive(text) });
  d.busy = go.then(() => done(true), (err) => done(false, err));
}

/** The reply is finished: the live message to turn into it, if one was shown in this chat (taken once). */
export async function takeLive(botId: string, chatId: string): Promise<number | null> {
  const d = drafts.get(botId);
  if (!d) return null;
  drafts.delete(botId);
  if (d.timer) clearTimeout(d.timer);
  await d.busy; // a first message still on its way: its id is the one to finish
  return d.chatId === chatId && d.shown ? d.messageId : null;
}
/** For tests. */
export const liveDraft = (botId: string) => drafts.get(botId) ?? null;
