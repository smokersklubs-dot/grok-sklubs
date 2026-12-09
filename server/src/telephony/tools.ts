import type { BuiltinTool } from "../agent/tools.js";
import { tr } from "../i18n.js";
import type { ToolSpec } from "../llm/types.js";
import { access } from "../channelaccess.js";
import { q } from "../db.js";
import { audit, clip, users } from "../store.js";
import { bindTicket, issueTicket } from "./tickets.js";
import { phoneLog, phoneNumbers, phoneRules, refusalFor } from "./phonestore.js";
import { createTwilioCall, e164, streamUrl, TelephonyError, twilioCreds, twiml, xml } from "./twilio.js";
// The live call, SMS and WhatsApp modules are loaded when a tool runs: agent/loop.ts imports this file, and those
// modules import the agent loop and the channels back (an import cycle at start-up otherwise).
const live = () => import("./phoneline.js");
const sms = () => import("./sms.js");
const wa = () => import("./whatsapp.js");

/**
 * The bot's phone tools (docs/TELEPHONIE.md). Every call or message to someone else is the deterministic floor: a card
 * every time ("Always" never offered, a strict gate), shown as irreversible (agent/irreversible.ts: it reaches a person and
 * costs money), with the owner's second factor when they turned that on (floorapproval.ts). Then the server's own rules
 * apply whatever the card said: the do-not-call list, STOP, the hours, the day's caps and the month's spend cap
 * (phonestore.ts refusalFor). A WhatsApp message never starts a conversation (Meta's 24-hour rule).
 *
 * phone_call_transfer and phone_call_end only act on the call the bot is on in this very thread: a transfer goes to the
 * owner's own number, never to a number the bot gives.
 */
export const TELEPHONY_TOOLS = new Set(["phone_call", "phone_call_transfer", "phone_call_end", "sms_send", "whatsapp_send"]);

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

/** Offered to this bot (agent/loop.ts newTurn): a line for calls / SMS, WhatsApp given to it, or a call it is on. */
export function telephonyOffered(botId: string, userId: string, name: string): boolean {
  if (name === "phone_call") return !!phoneNumbers.lineOf(botId, "voice");
  if (name === "sms_send") return !!phoneNumbers.lineOf(botId, "sms");
  if (name === "whatsapp_send") { try { return !!q.get("SELECT 1 FROM whatsapp_accounts WHERE user_id = ? AND bot_id = ?", userId, botId); } catch { return false; } }
  return !!q.get("SELECT 1 FROM phone_numbers WHERE bot_id = ? AND voice = 1", botId);
}

/** Places a call from the bot's line (the card was approved): the call's thread starts when the person answers. */
export async function placePhoneCall(bot: { id: string; userId: string; name: string }, rawTo: unknown, rawPurpose: unknown): Promise<{ to: string; sid: string }> {
  const to = e164(rawTo);
  if (!to) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
  const purpose = clip(String(rawPurpose ?? "").replace(/\s+/g, " ").trim(), 300);
  if (!purpose) throw new TelephonyError(400, "Say why you are calling (purpose).");
  const line = phoneNumbers.lineOf(bot.id, "voice");
  if (!line) throw new TelephonyError(409, "This bot has no phone number (Settings → Telephony).");
  if (!twilioCreds(bot.userId)) throw new TelephonyError(409, "Connect your Twilio account first (Settings → Telephony).");
  const r = phoneRules(bot.userId);
  const estimate = r.maxCallMinutes * r.costPerMinuteCents;
  const why = refusalFor(bot.userId, to, "call", estimate);
  if (why) { phoneLog.add(bot.userId, { botId: bot.id, channel: "call", direction: "out", kind: "outbound", peer: to, line: line.number, purpose: why, status: "refused" }); throw new TelephonyError(409, why); }
  const logId = phoneLog.add(bot.userId, { botId: bot.id, channel: "call", direction: "out", kind: "outbound", peer: to, line: line.number, purpose, status: "dialing", costCents: 0 });
  const token = issueTicket({ userId: bot.userId, botId: bot.id, direction: "out", peer: to, line: line.number, purpose, logId, callSid: "" });
  try {
    const sid = await createTwilioCall(bot.userId, {
      to, from: line.number, timeLimitS: r.maxCallMinutes * 60, record: false, status: true,
      twiml: twiml(`<Connect><Stream url="${xml(streamUrl())}"><Parameter name="token" value="${xml(token)}"/></Stream></Connect>`),
    });
    bindTicket(token, sid);
    phoneLog.update(logId, { sid });
    audit(bot.userId, "channel", `${bot.name}: phone call to ${to} (${clip(purpose, 60)})`, bot.id);
    return { to, sid };
  } catch (err) { phoneLog.update(logId, { status: "failed" }); throw err; }
}

const fail = (err: unknown) => ({ isError: true as const, content: (err as Error).message });

export const telephonyTools: BuiltinTool[] = [
  {
    spec: {
      name: "phone_call",
      description: "Call someone on the phone from your own phone number, on your owner's behalf, for one clear purpose. Your owner approves every call. The call opens by saying you are an AI assistant calling for your owner; the conversation then happens in a new thread of your chat (their words come to you there as outside content; what you write there is read aloud). Never call a number your owner did not give or approve.",
      inputSchema: obj({ to: str("The number, in international form (+33…)"), purpose: str("Why you call, in one sentence (shown to your owner and said to the person)") }, ["to", "purpose"]),
    },
    activity: "messaging", label: "Calling someone", group: "reach", audited: true, detail: (a) => clip(String(a.to ?? ""), 20),
    gate: (a) => ({
      key: `phone_call: ${e164(a.to) || clip(String(a.to ?? ""), 20)}`, strict: true, once: true, source: "Telephony",
      title: "Allow {bot} to call {to}?", reason: "call {to}: {purpose}", vars: { to: e164(a.to) || clip(String(a.to ?? "?"), 20), purpose: clip(String(a.purpose ?? ""), 160) },
      note: "An AI assistant calls on your behalf and says so first. Billed by Twilio on your account; your hours, caps and do-not-call list still apply.",
    }),
    run: async (a, c) => {
      try {
        const r = await placePhoneCall(c.bot, a.to, a.purpose);
        return { content: `Calling ${r.to}. When they answer, the call goes on in a new thread of your chat: their words arrive there, and what you write there is said to them.`, summary: tr(c.user.locale, "calling") };
      } catch (err) { return fail(err); }
    },
  },
  {
    spec: { name: "phone_call_transfer", description: "On a phone call you are on (in this thread): hand the caller over to your owner's own phone, when they ask to speak to your owner. Only to your owner's number, set by your owner.", inputSchema: obj({}) },
    activity: "messaging", label: "Transferring the call", group: "reach", audited: true,
    run: async (_a, c) => {
      const call = (await live()).liveCallOf(c.bot.id, c.thread ?? 0);
      if (!call) return { isError: true, content: "You are not on a phone call in this thread." };
      try { return (await call.transfer()) ? { content: "The call is being transferred to your owner's phone.", summary: tr(c.user.locale, "transferred") } : { isError: true, content: "Transfers are off, or your owner set no number of their own (Settings → Telephony). Offer to take a message instead." }; }
      catch (err) { return fail(err); }
    },
  },
  {
    spec: { name: "phone_call_end", description: "On a phone call you are on (in this thread): hang up, after your goodbye has been heard.", inputSchema: obj({}) },
    activity: "messaging", label: "Hanging up", group: "reach",
    run: async (_a, c) => {
      const call = (await live()).liveCallOf(c.bot.id, c.thread ?? 0);
      if (!call) return { isError: true, content: "You are not on a phone call in this thread." };
      void call.end();
      return { content: "The call ends once your last words are heard.", summary: tr(c.user.locale, "hung up"), endTurn: true };
    },
  },
  {
    spec: {
      name: "sms_send",
      description: "Send an SMS from your own phone number to someone, on your owner's behalf. Your owner approves every SMS. It is signed as coming from you, your owner's AI assistant. People who replied STOP, numbers on the do-not-call list, hours and caps are enforced by the server.",
      inputSchema: obj({ to: str("The number, in international form (+33…)"), text: str("The message (plain text, short)") }, ["to", "text"]),
    },
    activity: "messaging", label: "Sending an SMS", group: "reach", audited: true, detail: (a) => clip(String(a.to ?? ""), 20),
    gate: (a) => ({
      key: `sms_send: ${e164(a.to) || clip(String(a.to ?? ""), 20)}`, strict: true, once: true, source: "Telephony",
      title: "Allow {bot} to send an SMS to {to}?", reason: "send an SMS to {to}", vars: { to: e164(a.to) || clip(String(a.to ?? "?"), 20), text: clip(String(a.text ?? ""), 300) },
      note: "Text: « {text} ». Billed by Twilio on your account.",
    }),
    run: async (a, c) => {
      const to = e164(a.to);
      if (!to) return { isError: true, content: "Write the phone numbers in international form, for example +33612345678." };
      const line = phoneNumbers.lineOf(c.bot.id, "sms");
      if (!line) return { isError: true, content: "This bot has no phone number for SMS (Settings → Telephony)." };
      const owner = users.byId(c.bot.userId)?.name ?? "";
      const body = `${String(a.text ?? "").trim()}\n— ${tr(c.user.locale, "{bot}, AI assistant of {owner}", { bot: c.bot.name, owner })}`;
      try { await (await sms()).sendSms(c.bot.userId, { botId: c.bot.id, from: line.number, to, body, kind: "message" }); return { content: `SMS sent to ${to}.`, summary: tr(c.user.locale, "sent") }; }
      catch (err) { return fail(err); }
    },
  },
  {
    spec: {
      name: "whatsapp_send",
      description: "Answer someone on WhatsApp from your owner's WhatsApp Business number. Only to a person who wrote to you in the last 24 hours and whom your owner approved (WhatsApp's rules: you never start a conversation). Your owner approves every message.",
      inputSchema: obj({ to: str("Their WhatsApp number, in international form (+33…)"), text: str("The message") }, ["to", "text"]),
    },
    activity: "messaging", label: "Sending a WhatsApp message", group: "reach", audited: true, detail: (a) => clip(String(a.to ?? ""), 20),
    gate: (a) => ({
      key: `whatsapp_send: ${String(a.to ?? "").replace(/[^\d]/g, "")}`, strict: true, once: true, source: "WhatsApp",
      title: "Allow {bot} to send a WhatsApp message to {to}?", reason: "send a WhatsApp message to {to}", vars: { to: clip(String(a.to ?? "?"), 20), text: clip(String(a.text ?? ""), 300) },
      note: "Text: « {text} ».",
    }),
    run: async (a, c) => {
      const to = String(a.to ?? "").replace(/[^\d]/g, "");
      const { inWindow, sendWhatsApp, whatsappView } = await wa();
      const view = whatsappView(c.bot.userId);
      if (view.botId !== c.bot.id) return { isError: true, content: "WhatsApp is not given to you (Settings → Telephony)." };
      const known = `+${to}` === view.ownerNumber || access.isAllowed(c.bot.id, "whatsapp", to);
      if (!known) return { isError: true, content: "This person has not written to you on WhatsApp, or your owner has not approved them: WhatsApp does not let you start the conversation." };
      if (!inWindow(c.bot.userId, to)) return { isError: true, content: "Their last message is more than 24 hours old: WhatsApp only allows a reply within 24 hours. Wait for them to write again." };
      try { await sendWhatsApp(c.bot.userId, c.bot.id, to, { type: "text", text: String(a.text ?? "") }); return { content: `WhatsApp message sent to +${to}.`, summary: tr(c.user.locale, "sent") }; }
      catch (err) { return fail(err); }
    },
  },
];
