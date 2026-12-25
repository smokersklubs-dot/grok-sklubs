import type { Context, Hono } from "hono";
import { tr } from "../i18n.js";
import { checkFloorLink } from "../floorapproval.js";
import { fail } from "../routeinput.js";
import { bots, rows, users, type UserRecord } from "../store.js";
import { sttFor, ttsFor } from "../voice/providers.js";
import { approvalCallAnswer, approvalCallSigners, callOwnerForApproval } from "./approvalcall.js";
import { issueTicket } from "./tickets.js";
import { dnc, lineByNumber, lineCreds, linesOf, ownerNumberOf, phoneLog, phoneRules, savePhoneRules } from "./phonestore.js";
import { smsInbound } from "./twiliochannel.js";
import { e164, streamUrl, TelephonyError, twiml, validTwilioSignature, webhookUrl, xml, type TwilioCreds } from "./twilio.js";
import { signedByMeta, verifyWebhook, whatsappCloudInbound } from "./whatsappcloud.js";

/**
 * Telephony routes (docs/TELEPHONIE.md). A bot's number and its WhatsApp Business account are connected in its channels
 * (channelroutes.ts: PUT|DELETE /bots/:id/channels/twilio and /bots/:id/channels/whatsapp-cloud, owner only).
 *
 * Public webhooks — the provider calls them, so no session; each one proves who sent it before anything is read or done:
 *   POST /telephony/twilio/voice      an incoming call to a bot's number                → TwiML (<Connect><Stream>)
 *   POST /telephony/twilio/sms        an incoming SMS                                    → TwiML
 *   POST /telephony/twilio/status     a call's progress (StatusCallback)
 *   POST /telephony/twilio/approval?t=…  the owner's answer on an approval call         → TwiML
 *        all four: X-Twilio-Signature checked with the Auth Token of the account that owns that number / call / token,
 *        and the request's AccountSid must be that account's; otherwise 403 and nothing happens.
 *   GET  /telephony/whatsapp-cloud/:hook   Meta's subscription check (hub.verify_token, random per channel) → hub.challenge
 *   POST /telephony/whatsapp-cloud/:hook   messages (X-Hub-Signature-256 = HMAC-SHA256 of the raw body with the app secret)
 *
 * Behind the session, each account its own (Settings → Telephony):
 *   GET /telephony · PUT /telephony/rules · POST /telephony/dnc { number, note? } · DELETE /telephony/dnc/:number
 *   GET /telephony/log?limit= · POST /telephony/approvals/:id/call
 */

const form = async (c: Context) => Object.fromEntries(new URLSearchParams(await c.req.text().catch(() => "")));
const xmlOut = (c: Context, body: string, status = 200) => c.body(body, status as 200, { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" });

/** Twilio's signature, checked with the Auth Token of one of the accounts that may have sent this request. */
function signed(c: Context, accounts: (TwilioCreds | null)[], path: string, params: Record<string, string>): boolean {
  const query = new URL(c.req.url).search;
  return accounts.some((creds) => !!creds?.authToken && (!params.AccountSid || params.AccountSid === creds.accountSid)
    && validTwilioSignature(creds.authToken, webhookUrl(path) + query, params, c.req.header("x-twilio-signature")));
}

export function registerTelephonyPublic(api: Hono<any>) {
  api.post("/telephony/twilio/voice", async (c) => {
    const p = await form(c);
    const line = lineByNumber(p.To ?? "");
    if (!line || !signed(c, [lineCreds(line.botId)], "twilio/voice", p)) return c.text("Forbidden", 403);
    const loc = users.localeOf(line.userId);
    const bot = bots.byId(line.botId);
    const logId = phoneLog.add(line.userId, { botId: line.botId, channel: "call", direction: "in", kind: "inbound", peer: p.From || "?", line: line.number, status: "ringing", sid: p.CallSid });
    // Calls not turned on for this number, or no voice to answer with: a short sentence, and the call ends (logged).
    if (!bot || bot.kind !== "agent" || !line.voice || !sttFor(bot.userId) || !ttsFor(bot.userId, { botId: bot.id })) {
      phoneLog.update(logId, { status: "unanswered", ended: true });
      return xmlOut(c, twiml(`<Say>${xml(tr(loc, "Sorry, nobody can take your call right now. Please try again later."))}</Say><Hangup/>`));
    }
    const token = issueTicket({ userId: line.userId, botId: bot.id, direction: "in", peer: p.From || "?", line: line.number, purpose: "", logId, callSid: p.CallSid ?? "" });
    return xmlOut(c, twiml(`<Connect><Stream url="${xml(streamUrl())}"><Parameter name="token" value="${xml(token)}"/></Stream></Connect>`));
  });

  api.post("/telephony/twilio/sms", async (c) => {
    const p = await form(c);
    const line = lineByNumber(p.To ?? "");
    if (!line || !signed(c, [lineCreds(line.botId)], "twilio/sms", p)) return c.text("Forbidden", 403);
    return xmlOut(c, await smsInbound(p));
  });

  api.post("/telephony/twilio/status", async (c) => {
    const p = await form(c);
    const entry = p.CallSid ? phoneLog.bySid(p.CallSid) : null;
    if (!entry || !entry.botId || !signed(c, [lineCreds(entry.botId)], "twilio/status", p)) return c.text("Forbidden", 403);
    const status = String(p.CallStatus ?? "");
    if (["no-answer", "busy", "failed", "canceled"].includes(status)) {
      phoneLog.update(entry.id, { status, ended: true, costCents: 0 });
      const bot = bots.byId(entry.botId);
      if (bot && entry.kind === "outbound") {
        const loc = users.localeOf(entry.userId);
        rows.append(bot, { kind: "event", event: "call", text: tr(loc, "The call to {peer} did not go through ({status}).", { peer: entry.peer, status: tr(loc, status) }) }, 0);
      }
    } else if (status === "completed" && entry.status !== "completed") {
      const secs = Math.max(0, Number(p.CallDuration) || 0);
      phoneLog.update(entry.id, { status: "completed", durationS: secs, ended: true, costCents: Math.ceil(secs / 60) * phoneRules(entry.userId).costPerMinuteCents });
    }
    return c.body(null, 204);
  });

  api.post("/telephony/twilio/approval", async (c) => {
    const p = await form(c);
    const token = c.req.query("t") ?? "";
    const signers = approvalCallSigners(token);
    if (!signers.length || !signed(c, signers, "twilio/approval", p)) return c.text("Forbidden", 403);
    return xmlOut(c, approvalCallAnswer(token, p));
  });

  api.get("/telephony/whatsapp-cloud/:hook", (c) => {
    const challenge = verifyWebhook(c.req.param("hook"), c.req.query());
    return challenge === null ? c.text("Forbidden", 403) : c.text(challenge, 200);
  });
  api.post("/telephony/whatsapp-cloud/:hook", async (c) => {
    const hook = c.req.param("hook");
    const raw = await c.req.text().catch(() => "");
    if (!signedByMeta(hook, raw, c.req.header("x-hub-signature-256"))) return c.text("Forbidden", 401);
    let payload: unknown = null;
    try { payload = JSON.parse(raw); } catch { return c.text("Bad Request", 400); }
    // Meta wants a quick 200; the messages are handled right after.
    void whatsappCloudInbound(hook, payload);
    return c.text("ok", 200);
  });
}

type E = { Variables: { user: UserRecord } };
export function registerTelephonyRoutes(api: Hono<E>) {
  const user = (c: Context<E>) => c.get("user");
  const json = async (c: Context<E>) => { const b = await c.req.json().catch(() => ({})); return (b && typeof b === "object" && !Array.isArray(b) ? b : {}) as Record<string, unknown>; };
  const run = async <T>(c: Context<E>, fn: () => T | Promise<T>) => {
    try { return c.json(await fn() as object); } catch (err) { if (err instanceof TelephonyError) fail(err.status, tr(user(c).locale, err.message)); throw err; }
  };
  const view = (userId: string) => ({
    lines: linesOf(userId).map((l) => ({ botId: l.botId, botName: bots.byId(l.botId)?.name ?? "", number: l.number, sms: l.sms, voice: l.voice })),
    rules: { ...phoneRules(userId), ownerNumberShown: ownerNumberOf(userId) }, dnc: dnc.list(userId),
  });
  api.get("/telephony", (c) => c.json(view(user(c).id)));
  api.put("/telephony/rules", (c) => run(c, async () => {
    const id = user(c).id, b = await json(c);
    // The number the approval call rings: changing it is linking it (floorapproval.ts, the option « code before sensitive approvals »).
    const number = b.ownerNumber === "" ? "" : e164(b.ownerNumber);
    if (b.ownerNumber !== undefined && (number || b.ownerNumber === "") && number !== phoneRules(id).ownerNumber) checkFloorLink(id, b.code);
    savePhoneRules(id, b); return view(id);
  }));
  api.post("/telephony/dnc", (c) => run(c, async () => { const b = await json(c); dnc.add(user(c).id, b.number, b.note); return view(user(c).id); }));
  api.delete("/telephony/dnc/:number", (c) => run(c, () => { if (!dnc.remove(user(c).id, decodeURIComponent(c.req.param("number")))) throw new TelephonyError(404, "This number is not in your list."); return view(user(c).id); }));
  api.get("/telephony/log", (c) => c.json({ log: phoneLog.list(user(c).id, Number(c.req.query("limit")) || 50) }));
  api.post("/telephony/approvals/:id/call", (c) => run(c, async () => ({ ok: true, ...(await callOwnerForApproval(user(c).id, c.req.param("id"))) })));
}
