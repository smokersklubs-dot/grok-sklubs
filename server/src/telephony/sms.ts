import { onApproved } from "../channelaccess.js";
import { ownerMessage, registerContactSink, strangerMessage } from "../channelrelay.js";
import { stopAllWork } from "../channelstatus.js";
import { chText } from "../channeltext.js";
import { tr } from "../i18n.js";
import { audit, bots, clip, users, type BotRecord } from "../store.js";
import { commandAnswer } from "../telegram.js";
import { optOuts, ownerNumberOf, phoneLog, phoneNumbers, phoneRules, refusalFor, START_WORDS, STOP_WORDS } from "./phonestore.js";
import { sendTwilioSms, TelephonyError, twiml, xml } from "./twilio.js";

/**
 * SMS as a channel of a bot (docs/TELEPHONIE.md), through the owner's Twilio number given to that bot — never the phone's
 * own SMS permission: everything happens on the server with Twilio's API.
 *
 *  - Someone texts the bot's number: like Telegram, Slack or Discord (channelrelay.ts), an unknown sender gets an access
 *    code and nothing reaches the bot until the owner approves them in the bot's Channels tab; then their texts reach the
 *    bot as an outside person's, in a thread of their own, and its replies come back by SMS.
 *  - STOP (and ARRET, UNSUBSCRIBE…) is honoured at once: that number gets nothing more from any of the owner's bots until
 *    it sends START. Twilio also applies its own opt-out handling on some numbers (https://help.twilio.com/articles/223134027).
 *  - The owner's own number: only when they turned it on (Settings → Telephony), because the sender of an SMS can be
 *    faked. Then !etat, !taches, !stop, !usage, !memoire, !aide are answered by the server, anything else is a message to
 *    the bot, whose replies come back by SMS for 30 minutes. Approvals are never answered by SMS (the app, the
 *    approval call or WhatsApp's buttons do that).
 *  - Every SMS sent counts in the day's cap and the month's spend cap (phonestore.ts refusalFor).
 */

/** Markdown as plain SMS text (links kept as addresses). */
export function smsText(md: string): string {
  return md
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "$1 $2")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** Segments Twilio bills (GSM-7: 160 characters, 153 when split; anything else: 70, 67). Approximate. */
export const smsSegments = (s: string) => { const gsm = /^[\x20-\x7E\n\r£¥èéùìòÇØøÅåÄÖÑÜ§¿äöñüà€]*$/.test(s); const one = gsm ? 160 : 70, many = gsm ? 153 : 67; return s.length <= one ? 1 : Math.ceil(s.length / many); };

/**
 * Sends one SMS from a bot's line. Checks the opt-outs, the do-not-call list, the hours and the caps (`skipHours`: an
 * answer in a conversation the person started, which still respects STOP, the list and the caps).
 */
export async function sendSms(userId: string, o: { botId: string | null; from: string; to: string; body: string; kind: string; skipHours?: boolean }): Promise<string> {
  const text = clip(smsText(o.body), 1500);
  if (!text) throw new TelephonyError(400, "Write the message first.");
  const r = phoneRules(userId);
  const cost = smsSegments(text) * r.costPerSmsCents;
  const why = refusalFor(userId, o.to, "sms", cost, Date.now(), { ignoreHours: o.skipHours });
  if (why) { phoneLog.add(userId, { botId: o.botId, channel: "sms", direction: "out", kind: o.kind, peer: o.to, line: o.from, status: "refused", purpose: why }); throw new TelephonyError(409, why); }
  const id = phoneLog.add(userId, { botId: o.botId, channel: "sms", direction: "out", kind: o.kind, peer: o.to, line: o.from, status: "sending", costCents: cost, purpose: clip(text, 120) });
  try {
    const sid = await sendTwilioSms(userId, { from: o.from, to: o.to, body: text });
    phoneLog.update(id, { status: "sent", sid });
    return sid;
  } catch (err) {
    phoneLog.update(id, { status: "failed", costCents: 0 });
    throw err;
  }
}

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};

/**
 * An SMS that arrived on one of the owner's numbers (Twilio's webhook, already signature-checked). Returns the TwiML to
 * answer with: an immediate reply when one is due (STOP confirmation), else an empty response (replies go out later).
 */
export async function smsInbound(p: Record<string, string>): Promise<string> {
  const to = p.To ?? "", from = p.From ?? "", body = String(p.Body ?? "").trim();
  const line = phoneNumbers.byNumber(to);
  if (!line) return twiml("");
  const userId = line.userId;
  const loc = users.localeOf(userId);
  const bot = line.botId ? bots.byId(line.botId) : null;
  phoneLog.add(userId, { botId: bot?.id ?? null, channel: "sms", direction: "in", kind: "message", peer: from, line: to, status: "received", sid: p.MessageSid, purpose: clip(body, 120) });
  const word = body.toLowerCase().replace(/[.!]+$/, "").trim();
  if (STOP_WORDS.has(word)) {
    optOuts.add(userId, "sms", from);
    audit(userId, "channel", `SMS opt-out (STOP) from ${from}`);
    return twiml(`<Message>${xml(tr(loc, "You will receive no more messages from this number. Send START to receive them again."))}</Message>`);
  }
  if (START_WORDS.has(word) && optOuts.has(userId, "sms", from)) {
    optOuts.remove(userId, "sms", from);
    return twiml(`<Message>${xml(tr(loc, "Messages from this number are back on. Send STOP to stop them."))}</Message>`);
  }
  if (!bot || bot.kind !== "agent" || bot.userId !== userId) return twiml("");
  const reply = (t: string) => sendSms(userId, { botId: bot.id, from: to, to: from, body: t, kind: "reply", skipHours: true }).catch((err) => console.error("[sms reply]", (err as Error).message));
  if (from === ownerNumberOf(userId)) {
    if (!phoneRules(userId).ownerSmsCommands) { void reply(tr(loc, "SMS from your number are not taken as yours: turn it on in Settings → Telephony, or write in the app.")); return twiml(""); }
    const cmd = /^[!/]([\p{L}]+)\s*$/u.exec(body)?.[1]?.toLowerCase();
    if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); void reply(commandAnswer(bot, COMMANDS[cmd])); audit(userId, "channel", `${bot.name}: SMS !${cmd}`, bot.id); return twiml(""); }
    const said = ownerMessage(bot, "sms", body, [], { text: async (t) => { await reply(t); } });
    if (said.paused) void reply(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
    return twiml("");
  }
  await strangerMessage(bot, "sms", { id: from, name: from, replyTo: from }, body, Number(p.NumMedia ?? 0) > 0, reply);
  return twiml("");
}

/** The SMS side of the channel registry (approved people's replies, « you are approved »). Called once at start. */
export function startSms() {
  registerContactSink("sms", (bot: BotRecord, c) => {
    const line = phoneNumbers.lineOf(bot.id, "sms");
    if (!line || !c.replyTo) return null;
    return { text: async (t) => { await sendSms(bot.userId, { botId: bot.id, from: line.number, to: c.replyTo!, body: t, kind: "reply", skipHours: true }).catch((err) => console.error("[sms contact]", (err as Error).message)); } };
  });
  onApproved("sms", (bot, c) => {
    const line = phoneNumbers.lineOf(bot.id, "sms");
    if (line && c.replyTo) void sendSms(bot.userId, { botId: bot.id, from: line.number, to: c.replyTo, body: chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name }), kind: "reply", skipHours: true }).catch(() => {});
  });
}
