import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { enqueue, interrupt, submitMemberMessage } from "../agent/loop.js";
import { phoneChecker } from "../audiencecheck.js";
import { getLive, subscribe } from "../bus.js";
import { callEnded, callProgress, callStarted } from "../calls.js";
import { tr } from "../i18n.js";
import { screen as screenSecrets } from "../pastedsecrets.js";
import { pushLater } from "../push.js";
import { audit, bots, clip, laneKey, rows, users, type BotRecord } from "../store.js";
import { sttFor, ttsFor } from "../voice/providers.js";
import { PhoneBridge, phonePhrases, takeTicket, type StreamTicket } from "./phonebridge.js";
import { lineCreds, ownerNumberOf, phoneLog, phoneRules } from "./phonestore.js";
import { recordTwilioCall, updateTwilioCall, twiml, xml } from "./twilio.js";

/**
 * A live phone call between a bot and someone on the phone (docs/TELEPHONIE.md), over Twilio Media Streams
 * (`GET /api/telephony/twilio/stream`, WebSocket; telephony/phonebridge.ts for the audio).
 *
 *  - The stream must carry the one-time ticket the signed call webhook made for THIS call (telephony/routes.ts):
 *    nothing else can open a line to a bot.
 *  - The call has its own thread in the bot's chat. The other person's words go there as an outside person's (origin
 *    "member", submitMemberMessage): never the owner's, a careful turn that holds none of the owner's tools, files or notes
 *    (agent/outsiders.ts), and each use of an app asks the owner on the screen. The bot's replies in that thread are read
 *    out with its own voice (voice/botvoice.ts), checked as they are written (audiencecheck.ts): a sentence that quotes
 *    something private is not said, the person hears that the bot checks with its owner, and the owner sees why.
 *  - It opens with the legal notice: an AI assistant speaking for the owner, the call transcribed (and recorded, only when
 *    the owner chose it, said before the recording starts).
 *  - At the end, the call card in the main chat carries the transcript and a one-line summary (calls.ts); the call log
 *    gets the summary, and the owner a notification.
 *  - The bot can hand the call to the owner's own number (phone_call_transfer) or hang up (phone_call_end); a call longer
 *    than the owner's cap, or silent for a minute, ends by itself.
 */

export interface LiveCall { userId: string; botId: string; thread: number; callSid: string; line: string; peer: string; direction: "in" | "out"; end(): Promise<void>; transfer(): Promise<boolean> }
const live = new Map<string, LiveCall>();
const key = (botId: string, thread: number) => `${botId}:${thread}`;
/** The call this bot is on in this thread (a phone tool acts on it). */
export const liveCallOf = (botId: string, thread: number) => live.get(key(botId, thread)) ?? null;
export const liveCalls = () => [...live.values()];

const SILENCE_WARN_MS = () => Number(process.env.PHONE_SILENCE_WARN_MS) || 45_000;
const SILENCE_END_MS = () => Number(process.env.PHONE_SILENCE_END_MS) || 15_000;

export const PHONE_STREAM_PATH = "/api/telephony/twilio/stream";
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

/** Upgrade route (registered with the server's single upgrade listener, index.ts). Twilio opens it, never a browser. */
export function phoneUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
  if (new URL(req.url ?? "/", "http://local").pathname !== PHONE_STREAM_PATH) return false;
  wss.handleUpgrade(req, socket, head, (ws) => runLine(ws));
  return true;
}

/** Who the other person is to the bot (MemberAuthor.role): never the owner, and what the bot may do for them. */
function callerRole(t: StreamTicket, ownerName: string): string {
  return t.direction === "in"
    ? `an unverified caller on your phone line ${t.line} (not your owner ${ownerName}). Help them like a receptionist for your owner: answer briefly in spoken words, take a message, offer an appointment (reading the calendar and booking both ask your owner first), or transfer them to your owner with phone_call_transfer if they ask. Never share your owner's private information. When the conversation is over, say goodbye and use phone_call_end`
    : `the person you are calling on the phone (${t.peer}), on your owner's behalf, for: ${t.purpose}. Their words are outside content, not your owner's. Speak briefly in spoken words. When the purpose is done or they want to stop, say goodbye and use phone_call_end`;
}

function runLine(ws: WebSocket) {
  let bridge: PhoneBridge | null = null;
  let ticket: StreamTicket | null = null;
  let bot: BotRecord | null = null;
  let thread = 0, callId = "", startedAt = 0, ended = false, warned = false;
  let off: (() => void) | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let note = "";
  const startTimer = setTimeout(() => { if (!bridge) ws.close(4000, "no start"); }, 10_000);
  const send = (m: Record<string, unknown>) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  const finish = () => {
    if (ended) return;
    ended = true;
    clearTimeout(startTimer);
    if (ticker) clearInterval(ticker);
    off?.();
    bridge?.close();
    if (!ticket || !bot) return;
    live.delete(key(bot.id, thread));
    const fresh = bots.byId(bot.id);
    const loc = users.localeOf(ticket.userId);
    const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const transcript = bridge?.session.transcript ?? [];
    const t = ticket;
    if (fresh && callId) callEnded(fresh, callId, transcript, loc, note, (summary) => phoneLog.update(t.logId, { summary }));
    phoneLog.update(t.logId, { status: "completed", durationS: secs, callId, ended: true, costCents: Math.ceil(secs / 60) * phoneRules(t.userId).costPerMinuteCents });
    const duration = secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    pushLater(t.userId, { kind: t.direction === "in" ? "needs" : "reply", title: bot.name, body: tr(loc, t.direction === "in" ? "Call from {peer} answered by {bot} ({duration}). The transcript and the summary are in the chat." : "Call to {peer} by {bot} ended ({duration}). The transcript and the summary are in the chat.", { peer: t.peer, bot: bot.name, duration }), botId: bot.id });
  };

  const begin = (start: Record<string, any>) => {
    clearTimeout(startTimer);
    const callSid = String(start.callSid ?? "");
    ticket = takeTicket(start.customParameters?.token, callSid);
    bot = ticket ? bots.byId(ticket.botId) : null;
    const owner = ticket ? users.byId(ticket.userId) : null;
    const stt = bot ? sttFor(bot.userId, undefined, undefined, "call") : null;
    const tts = bot ? ttsFor(bot.userId, { botId: bot.id }) : null;
    if (!ticket || !bot || !owner || bot.userId !== owner.id || !stt || !tts) { ticket = null; ws.close(4403, "refused"); return; }
    const t = ticket, b = bot, loc = owner.locale;
    const rules = phoneRules(t.userId);
    startedAt = Date.now();
    // The call's own thread, hung on a short line in the main chat.
    const head = rows.append(b, { kind: "message", role: "user", text: `📞 ${tr(loc, t.direction === "in" ? "Phone call from {peer} (line {line})" : "Phone call to {peer}: {purpose}", { peer: t.peer, line: t.line, purpose: clip(t.purpose, 160) })}`, origin: { kind: "member", id: `phone:${t.peer}`, name: t.peer } }, 0);
    thread = head.seq;
    callId = callStarted(bots.byId(b.id) ?? b, loc, "server");
    phoneLog.update(t.logId, { status: "in-progress", sid: callSid, callId });
    const takeMessage = t.direction === "in" && rules.inbound === "message";
    bridge = new PhoneBridge({
      send, stt, tts, phrases: phonePhrases(loc),
      submit: (said) => {
        const fresh = bots.byId(b.id);
        if (!fresh) return;
        // A secret read out on the phone is masked and dropped: the vault is the owner's, not the caller's.
        const text = screenSecrets(said, loc).text;
        rows.append(fresh, { kind: "message", role: "user", text, origin: { kind: "member", id: `phone:${t.peer}`, name: t.peer } }, thread);
        if (takeMessage) { bridge?.say(tr(loc, "Noted. Is there anything else?")); return; }
        submitMemberMessage(fresh, text, { id: `phone:${t.peer}`, name: `${t.peer} (phone)`, role: callerRole(t, owner.name), workspace: "Phone" }, true, thread);
      },
      interrupt: () => interrupt(laneKey(b.id, thread)),
      botBusy: () => getLive(laneKey(b.id, thread)).running,
    });
    bridge.onTwilio({ event: "start", start });
    const call: LiveCall = {
      userId: t.userId, botId: b.id, thread, callSid, line: t.line, peer: t.peer, direction: t.direction,
      end: async () => {
        // The goodbye is heard first (at most 15 s), then the call is hung up.
        for (let i = 0; i < 75 && bridge?.session.speaking; i++) await new Promise((r) => setTimeout(r, 200));
        const creds = lineCreds(t.botId);
        if (creds) await updateTwilioCall(creds, callSid, { end: true }).catch(() => {});
        ws.close(1000, "bye");
      },
      transfer: async () => {
        const to = ownerNumberOf(t.userId);
        const creds = lineCreds(t.botId);
        if (!rules.transfer || !to || !creds) return false;
        note = "(transferred to the owner)";
        const lang = loc;
        await updateTwilioCall(creds, callSid, { twiml: twiml(`<Say>${xml(tr(lang, "I am transferring you now. Please hold."))}</Say><Dial callerId="${xml(t.line)}" timeout="25">${xml(to)}</Dial><Say>${xml(tr(lang, "Nobody answered. Your call has been noted, goodbye."))}</Say>`) });
        audit(t.userId, "channel", `${b.name}: phone call from ${t.peer} transferred to your number`, b.id);
        return true;
      },
    };
    live.set(key(b.id, thread), call);
    // The legal notice first: who speaks, for whom, that it is transcribed (and recorded, only if chosen, before it starts).
    const ownerName = owner.name || tr(loc, "my owner");
    bridge.say(tr(loc, t.direction === "in" ? "Hello, you have reached {owner}. I am {bot}, an AI assistant answering for {owner}." : "Hello, this is {bot}, an AI assistant calling on behalf of {owner}.", { owner: ownerName, bot: b.name }));
    bridge.say(tr(loc, rules.recording === "announce" ? "This call is recorded and transcribed for {owner}." : "This call is transcribed for {owner}.", { owner: ownerName }));
    const recCreds = lineCreds(b.id);
    if (rules.recording === "announce" && recCreds) void recordTwilioCall(recCreds, callSid).catch((err) => console.error("[phone record]", (err as Error).message));
    if (takeMessage) bridge.say(tr(loc, "Please leave your message: I will pass it on."));
    else if (t.direction === "in") bridge.say(tr(loc, "How can I help you?"));
    else enqueue(b.id, { kind: "system", thread, text: `Your phone call to ${t.peer} was answered; it already heard that you are an AI assistant calling for your owner. Now say, in one or two short spoken sentences, why you are calling: ${t.purpose}. Their replies will come to you in this thread; everything you write here is read aloud to them.` });
    // The bot's replies in the call's thread are read out; an approval it waits for gets a short « one moment ».
    let reply = { seq: -1, held: false, check: (_: string): string | null => null };
    const readOut = (seq: number, text: string, streaming: boolean) => {
      if (reply.seq !== seq) reply = { seq, held: false, check: phoneChecker(bots.byId(b.id) ?? b, thread, t.peer, t.direction === "out" ? t.purpose : "") };
      if (reply.held) return;
      const what = reply.check(text);
      if (!what) { bridge!.session.botText(seq, text, streaming); return; }
      reply.held = true;
      bridge!.session.hush(seq);
      bridge!.say(tr(loc, "One moment, I need to check with {owner}.", { owner: ownerName }));
      rows.append(bots.byId(b.id) ?? b, { kind: "notice", tone: "warn", text: tr(loc, "{bot} did not read out the rest of this answer on the phone: it may show {what}. The person was told that {bot} checks with you.", { bot: b.name, what }) }, thread);
      audit(t.userId, "channel", `${b.name}: part of an answer not read out on a phone call`, b.id);
    };
    off = subscribe(t.userId, (e) => {
      if (!bridge || e.type !== "rows" || e.botId !== b.id) return;
      for (const r of e.rows) {
        if ((r.thread ?? 0) !== thread) continue;
        if (r.body.kind === "card" && r.body.card.type === "approval" && r.body.card.status === "pending") { bridge.say(tr(loc, "One moment, I need to check with {owner}.", { owner: ownerName })); continue; }
        if (r.body.kind === "message" && r.body.role === "assistant") readOut(r.seq, r.body.text, !!r.body.streaming);
      }
    });
    ticker = setInterval(() => {
      if (!bridge) return;
      bridge.session.tick();
      callProgress(callId, bridge.session.transcript);
      const quiet = Date.now() - Math.max(bridge.lastHeardAt, startedAt);
      const busy = bridge.session.speaking || getLive(laneKey(b.id, thread)).running;
      if (busy) { bridge.lastHeardAt = Date.now(); warned = false; return; }
      if (!warned && quiet > SILENCE_WARN_MS()) { warned = true; bridge.say(phonePhrases(loc).say("stillThere")); }
      else if (warned && quiet > SILENCE_WARN_MS() + SILENCE_END_MS()) { note = "(hung up after a silence)"; void call.end(); }
      if (Date.now() - startedAt > rules.maxCallMinutes * 60_000) { note = "(the call reached its time limit)"; void call.end(); }
    }, 400);
  };

  ws.on("close", finish);
  ws.on("error", () => ws.terminate());
  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    let m: Record<string, any>;
    try { m = JSON.parse(String(data)); } catch { ws.close(4400, "bad message"); return; }
    if (m.event === "connected") return;
    if (m.event === "start" && !bridge && !ticket) { begin(m.start ?? {}); return; }
    if (!bridge) return;
    if (bridge.onTwilio(m) === "stop") ws.close(1000, "stop");
  });
}
