/**
 * DS-Bot row 127 (the rest) — « Envoi raté gardé et renvoyable », on Telegram, Slack and Discord (our own code).
 *
 * When a reply could not be delivered to a messaging service (after the service's own retries: telegramsend.ts
 * withRetry, Slack and Discord wait once on 429), the parts that did NOT go out are kept here, and the notice in the web
 * chat carries « Renvoyer ». Pressing it sends exactly those parts again, to the same conversation — never the parts
 * that already arrived. A second failure to the same conversation while one is still waiting adds its text to the same
 * entry (one notice, one button), so a broken channel never floods the chat with notices.
 *
 *   POST /bots/:id/resend/:rid   (channelplusroutes.ts) → { ok: true } | 409 with the reason in words
 */
import { q } from "./db.js";
import { tr } from "./i18n.js";
import type { ContactChannel, ResendNoticeAction } from "./channeltypes.js";
import { audit, newId, now, rows, users, type BotRecord } from "./store.js";

q.run(`CREATE TABLE IF NOT EXISTS channel_failed_sends (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, channel TEXT NOT NULL, target TEXT NOT NULL,
  text TEXT NOT NULL, notice_seq INTEGER, generation INTEGER, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL)`);

/** Where the text was going: the conversation on that service (a chat id, a channel id) and its thread or topic, if any. */
export interface SendTarget { chat: string; thread?: string }
type Resender = (bot: BotRecord, target: SendTarget, text: string) => Promise<void>;
const resenders = new Map<ContactChannel, Resender>();
/** Each service says how to send one text again (throws when it still cannot). */
export const registerResender = (channel: ContactChannel, fn: Resender) => { resenders.set(channel, fn); };

/** Kept for at most this long and this many characters (an old failure is not worth resending blindly). */
export const RESEND_TTL_MS = 7 * 86400_000;
const MAX_TEXT = 40_000;

const LABEL: Record<ContactChannel, string> = { telegram: "Telegram", slack: "Slack", discord: "Discord", matrix: "Matrix", signal: "Signal", whatsapp: "WhatsApp", imessage: "iMessage", sms: "SMS", whatsapp_cloud: "WhatsApp Business" };

/**
 * A text that could not go out. Returns the entry's id, and whether a notice must be written for it (false when it was
 * added to an entry that already waits for the same conversation).
 */
export function keepFailed(bot: Pick<BotRecord, "id">, channel: ContactChannel, target: SendTarget, text: string): { id: string; fresh: boolean } {
  const key = JSON.stringify(target);
  const open = q.get<{ id: string; text: string }>("SELECT id, text FROM channel_failed_sends WHERE bot_id = ? AND channel = ? AND target = ? AND status = 'pending' AND created_at > ? ORDER BY created_at DESC LIMIT 1", bot.id, channel, key, now() - RESEND_TTL_MS);
  if (open) {
    q.run("UPDATE channel_failed_sends SET text = ? WHERE id = ?", `${open.text}\n\n${text}`.slice(-MAX_TEXT), open.id);
    return { id: open.id, fresh: false };
  }
  const id = newId("rsd");
  q.run("INSERT INTO channel_failed_sends (id, bot_id, channel, target, text, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, bot.id, channel, key, text.slice(-MAX_TEXT), now());
  q.run("DELETE FROM channel_failed_sends WHERE created_at < ?", now() - RESEND_TTL_MS);
  return { id, fresh: true };
}

/** The notice's action for an entry (the button « Renvoyer »). */
export const resendAction = (id: string): ResendNoticeAction => ({ kind: "resend", resendId: id, status: "pending" });

/** Ties the notice written for an entry to it (so « Renvoyer » can mark it done). */
export function noteNotice(id: string, generation: number, seq: number) { q.run("UPDATE channel_failed_sends SET notice_seq = ?, generation = ? WHERE id = ?", seq, generation, id); }

/** Slack and Discord: a text that did not go out → kept, and one notice with « Renvoyer » (none when one already waits). */
export function failedSend(bot: BotRecord, channel: ContactChannel, target: SendTarget, text: string): string {
  const k = keepFailed(bot, channel, target, text);
  if (k.fresh) {
    const loc = users.localeOf(bot.userId);
    const row = rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "A message could not be sent to {channel}. It stays readable here.", { channel: LABEL[channel] }), action: resendAction(k.id) });
    noteNotice(k.id, row.generation, row.seq);
  }
  return k.id;
}

export class ResendRefused extends Error {}

/** « Renvoyer »: the kept text goes out again to the same conversation. */
export async function resend(bot: BotRecord, id: string): Promise<void> {
  const r = q.get<{ channel: string; target: string; text: string; status: string; notice_seq: number | null; generation: number | null }>("SELECT channel, target, text, status, notice_seq, generation FROM channel_failed_sends WHERE id = ? AND bot_id = ?", id, bot.id);
  const loc = users.localeOf(bot.userId);
  if (!r) throw new ResendRefused(tr(loc, "This message is no longer kept: it cannot be sent again."));
  if (r.status !== "pending") throw new ResendRefused(tr(loc, "This message was already sent again."));
  const fn = resenders.get(r.channel as ContactChannel);
  if (!fn) throw new ResendRefused(tr(loc, "This channel is no longer connected."));
  let target: SendTarget;
  try { target = JSON.parse(r.target) as SendTarget; } catch { throw new ResendRefused(tr(loc, "This message is no longer kept: it cannot be sent again.")); }
  try { await fn(bot, target, r.text); } catch (err) {
    throw new ResendRefused(tr(loc, "{channel} still refuses: {why}", { channel: LABEL[r.channel as ContactChannel] ?? r.channel, why: String((err as Error)?.message ?? err).slice(0, 200) }));
  }
  q.run("UPDATE channel_failed_sends SET status = 'sent' WHERE id = ?", id);
  audit(bot.userId, "channel", `${bot.name}: failed message sent again to ${r.channel}`, bot.id);
  if (r.notice_seq !== null && r.generation !== null) {
    const row = rows.get(bot.id, r.generation, r.notice_seq);
    if (row?.body.kind === "notice" && row.body.action?.kind === "resend") rows.rewrite(bot, r.generation, r.notice_seq, { ...row.body, tone: "info", action: { ...row.body.action, status: "done" } });
  }
}

/** For tests and the routes: an entry's state. */
export const failedEntry = (id: string) => q.get<{ channel: string; target: string; text: string; status: string }>("SELECT channel, target, text, status FROM channel_failed_sends WHERE id = ?", id) ?? null;
