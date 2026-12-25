import { newLinkCode, onApproved } from "../channelaccess.js";
import { ownerMessage, registerContactSink, strangerMessage } from "../channelrelay.js";
import { stopAllWork } from "../channelstatus.js";
import { channelStore } from "../channelstore.js";
import { chText } from "../channeltext.js";
import type { TwilioChannelStatus } from "../channeltypes.js";
import { tr } from "../i18n.js";
import { audit, bots, clip, users, type BotRecord } from "../store.js";
import { commandAnswer } from "../telegram.js";
import { ACCOUNT, USERNAME } from "../voice/remindercall.js";
import { lineByNumber, lineCreds, lineOf, optOuts, phoneLog, phoneRules, refusalFor, START_WORDS, STOP_WORDS, type TwilioInfo, type TwilioSecret } from "./phonestore.js";
import { configureTwilioNumber, e164, findTwilioNumber, publicHttps, sendTwilioSms, TelephonyError, twiml, webhookUrl, xml, type TwilioCreds } from "./twilio.js";

/**
 * A bot's own phone number as a channel (docs/TELEPHONIE.md), kind "twilio" in `bot_channels` like Slack or Signal
 * (channelstore.ts): the owner's Twilio account (sealed) and one of its numbers, used for SMS and/or phone calls. Everything
 * goes through Twilio's API on the server — never the phone's own SMS or call permissions.
 *
 *  - Connect (Bot settings → Channels → « SMS et appels (Twilio) »): the account must own the number (checked with Twilio,
 *    which also proves the key works); when this server has a public https address, Sklubot points the number's
 *    webhooks at it, otherwise the screen shows the three addresses to paste in the Twilio console. A number serves one bot.
 *  - Someone texts the bot's number: like Telegram or Signal (channelrelay.ts), an unknown sender gets an access code and
 *    nothing reaches the bot until the owner approves them; then their texts reach the bot as an outside person's, in a
 *    thread of their own, and its replies come back by SMS (each one counted in the caps, phonestore.ts refusalFor).
 *  - STOP (ARRET, UNSUBSCRIBE…) is honoured at once for every bot of the account, until START.
 *  - The owner links their mobile by texting the link code shown on the screen. Because the sender of an SMS can be faked,
 *    their later texts count as theirs only when they turned that on (Settings → Telephony): then !etat, !taches, !stop,
 *    !usage, !memoire, !aide are answered by the server and anything else is a message to the bot. Approvals are never
 *    answered by SMS (the app, the approval call or WhatsApp Business's buttons do that).
 *  - Calls on this number: telephony/phoneline.ts (incoming and outgoing), telephony/tools.ts (phone_call, sms_send).
 */

export const twilioLink = {
  status(bot: BotRecord): TwilioChannelStatus {
    const i = channelStore.info<TwilioInfo>(bot.id, "twilio");
    return {
      connected: !!i, number: i?.number ?? null, accountSid: i?.accountSid ?? null, sms: !!i?.sms, voice: !!i?.voice,
      linked: !!i?.ownerNumber, linkCode: i && !i.ownerNumber ? i.linkCode : null, webhooksSet: !!i?.webhooksSet,
      webhooks: { voice: webhookUrl("twilio/voice"), sms: webhookUrl("twilio/sms"), status: webhookUrl("twilio/status") }, error: i?.error ?? null,
    };
  },
  /** Checks the account owns the number, seals the secrets, then sets the webhooks when this server is publicly reachable. */
  async connect(bot: BotRecord, raw: Record<string, unknown>): Promise<TwilioChannelStatus> {
    const cur = channelStore.get<TwilioSecret, TwilioInfo>(bot.id, "twilio");
    const s = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, "") : "");
    const accountSid = s(raw.accountSid) || cur?.info.accountSid || "";
    const username = s(raw.username) || accountSid;
    const secret = s(raw.secret) || (cur && cur.info.accountSid === accountSid ? cur.secret.secret : "");
    const authToken = s(raw.authToken) || (cur && cur.info.accountSid === accountSid ? cur.secret.authToken : null) || null;
    if (!ACCOUNT.test(accountSid)) throw new TelephonyError(400, "The Account SID starts with AC followed by 32 letters and digits (Twilio console).");
    if (!USERNAME.test(username)) throw new TelephonyError(400, "The key SID starts with AC or SK followed by 32 letters and digits.");
    if (!secret || secret.length > 200 || (authToken && authToken.length > 200)) throw new TelephonyError(400, "Paste the Auth Token (or the API key's secret).");
    if (username.startsWith("SK") && !authToken) throw new TelephonyError(400, "With an API key, also paste the account's Auth Token: Twilio signs its webhooks with it.");
    const number = e164(raw.number);
    if (!number) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
    const sms = raw.sms !== false, voice = raw.voice !== false;
    if (!sms && !voice) throw new TelephonyError(400, "Choose SMS, calls, or both.");
    const other = lineByNumber(number);
    if (other && other.botId !== bot.id) throw new TelephonyError(409, "This number is already used by another bot.");
    const creds: TwilioCreds = { accountSid, username, secret, authToken: authToken ?? (username.startsWith("AC") ? secret : null) };
    const found = await findTwilioNumber(creds, number);
    if (!found) throw new TelephonyError(400, "This number is not in this Twilio account (Phone Numbers → Manage → Active numbers).");
    let webhooksSet = false, error: string | null = null;
    if (publicHttps() && found.sid) {
      try { await configureTwilioNumber(creds, found.sid); webhooksSet = true; } catch (err) { error = (err as Error).message; }
    }
    const keep = cur && cur.info.number === number ? cur.info : null;
    channelStore.set(bot.id, "twilio", { username, secret, authToken } satisfies TwilioSecret, {
      accountSid, number, numberSid: found.sid, sms, voice, ownerNumber: keep?.ownerNumber ?? null, linkCode: keep?.ownerNumber ? null : keep?.linkCode ?? newLinkCode(), webhooksSet, error,
    } satisfies TwilioInfo);
    audit(bot.userId, "channel", `${bot.name}: phone number ${number} connected (${[sms ? "SMS" : "", voice ? "calls" : ""].filter(Boolean).join(", ")})`, bot.id);
    return twilioLink.status(bot);
  },
  disconnect(bot: BotRecord) {
    channelStore.remove(bot.id, "twilio");
    audit(bot.userId, "channel", `${bot.name}: phone number disconnected`, bot.id);
  },
};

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
export async function sendSms(botId: string, o: { to: string; body: string; kind: string; skipHours?: boolean }): Promise<string> {
  const line = lineOf(botId, "sms"), creds = lineCreds(botId);
  if (!line || !creds) throw new TelephonyError(409, "This bot has no phone number for SMS (Bot settings → Channels).");
  const userId = line.userId;
  const text = clip(smsText(o.body), 1500);
  if (!text) throw new TelephonyError(400, "Write the message first.");
  const cost = smsSegments(text) * phoneRules(userId).costPerSmsCents;
  const why = refusalFor(userId, o.to, "sms", cost, Date.now(), { ignoreHours: o.skipHours });
  if (why) { phoneLog.add(userId, { botId, channel: "sms", direction: "out", kind: o.kind, peer: o.to, line: line.number, status: "refused", purpose: why }); throw new TelephonyError(409, why); }
  const id = phoneLog.add(userId, { botId, channel: "sms", direction: "out", kind: o.kind, peer: o.to, line: line.number, status: "sending", costCents: cost, purpose: clip(text, 120) });
  try {
    const sid = await sendTwilioSms(creds, { from: line.number, to: o.to, body: text });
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
 * An SMS that arrived on a bot's number (Twilio's webhook, already signature-checked). Returns the TwiML to answer with:
 * an immediate reply when one is due (STOP confirmation), else an empty response (replies go out later).
 */
export async function smsInbound(p: Record<string, string>): Promise<string> {
  const to = p.To ?? "", from = p.From ?? "", body = String(p.Body ?? "").trim();
  const line = lineByNumber(to);
  if (!line) return twiml("");
  const userId = line.userId;
  const loc = users.localeOf(userId);
  const bot = bots.byId(line.botId);
  phoneLog.add(userId, { botId: line.botId, channel: "sms", direction: "in", kind: "message", peer: from, line: to, status: "received", sid: p.MessageSid, purpose: clip(body, 120) });
  const word = body.toLowerCase().replace(/(?<![.!])[.!]+$/, "").trim();
  if (STOP_WORDS.has(word)) {
    optOuts.add(userId, "sms", from);
    audit(userId, "channel", `SMS opt-out (STOP) from ${from}`);
    return twiml(`<Message>${xml(tr(loc, "You will receive no more messages from this number. Send START to receive them again."))}</Message>`);
  }
  if (START_WORDS.has(word) && optOuts.has(userId, "sms", from)) {
    optOuts.remove(userId, "sms", from);
    return twiml(`<Message>${xml(tr(loc, "Messages from this number are back on. Send STOP to stop them."))}</Message>`);
  }
  if (!bot || bot.kind !== "agent" || bot.userId !== userId || !line.sms) return twiml("");
  const info = channelStore.info<TwilioInfo>(bot.id, "twilio");
  const reply = (t: string) => sendSms(bot.id, { to: from, body: t, kind: "reply", skipHours: true }).catch((err) => console.error("[sms reply]", (err as Error).message));
  // The owner links their mobile with the code shown on the screen (once).
  if (info && !info.ownerNumber && info.linkCode && body.replace(/^[!/]?start\s+/i, "").trim().toUpperCase() === info.linkCode) {
    channelStore.patch<TwilioInfo>(bot.id, "twilio", (cur) => ({ ...cur, ownerNumber: from, linkCode: null }));
    audit(userId, "channel", `${bot.name}: SMS linked to the owner's mobile`, bot.id);
    void reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    return twiml("");
  }
  if (info?.ownerNumber && from === info.ownerNumber) {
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
export function startTwilioChannel() {
  registerContactSink("sms", (bot: BotRecord, c) => {
    if (!lineOf(bot.id, "sms") || !c.replyTo) return null;
    return { text: async (t) => { await sendSms(bot.id, { to: c.replyTo!, body: t, kind: "reply", skipHours: true }).catch((err) => console.error("[sms contact]", (err as Error).message)); } };
  });
  onApproved("sms", (bot, c) => {
    if (lineOf(bot.id, "sms") && c.replyTo) void sendSms(bot.id, { to: c.replyTo, body: chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name }), kind: "reply", skipHours: true }).catch(() => {});
  });
}
