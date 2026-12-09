import type { Context, Hono } from "hono";
import { tr } from "../i18n.js";
import { fail } from "../routeinput.js";
import { bots, rows, users, type UserRecord } from "../store.js";
import { sttFor, ttsFor } from "../voice/providers.js";
import { approvalCallAnswer, approvalCallOwner, callOwnerForApproval } from "./approvalcall.js";
import { issueTicket } from "./phonebridge.js";
import { dnc, ownerNumberOf, phoneLog, phoneNumbers, phoneRules, savePhoneRules } from "./phonestore.js";
import { smsInbound } from "./sms.js";
import {
  availableTwilioNumbers, buyTwilioNumber, configureTwilioNumber, listTwilioNumbers, removeTwilio, saveTwilio, streamUrl, TelephonyError,
  twilioCreds, twilioView, twiml, validTwilioSignature, webhookUrl, xml,
} from "./twilio.js";
import { removeWhatsApp, saveWhatsApp, signedByMeta, verifyWebhook, whatsappInbound, whatsappView } from "./whatsapp.js";

/**
 * Telephony routes (docs/TELEPHONIE.md, docs/API.md).
 *
 * Public webhooks (before the session check; each one proves who sent it):
 *   POST /telephony/twilio/voice      an incoming call to one of the owners' numbers  → TwiML (<Connect><Stream>)
 *   POST /telephony/twilio/sms        an incoming SMS                                  → TwiML
 *   POST /telephony/twilio/status     a call's progress (StatusCallback)
 *   POST /telephony/twilio/approval?t=…  the owner's answer on an approval call       → TwiML
 *        all four: X-Twilio-Signature checked with the number owner's Auth Token (twilio.ts validTwilioSignature)
 *   GET  /telephony/whatsapp/:hook    Meta's subscription check (hub.verify_token)
 *   POST /telephony/whatsapp/:hook    messages (X-Hub-Signature-256 with the owner's app secret)
 *
 * Behind the session, each account its own:
 *   GET /telephony · PUT|DELETE /telephony/twilio · GET /telephony/twilio/numbers · GET /telephony/twilio/available?country=FR
 *   POST /telephony/twilio/buy { number, confirm: true } · POST /telephony/numbers { number, sid?, voice?, sms? }
 *   PUT /telephony/numbers/:id { botId } · DELETE /telephony/numbers/:id · POST /telephony/numbers/:id/webhooks
 *   PUT /telephony/rules · POST /telephony/dnc { number, note? } · DELETE /telephony/dnc/:number
 *   PUT|DELETE /telephony/whatsapp · GET /telephony/log?limit= · POST /telephony/approvals/:id/call
 */

const form = async (c: Context) => Object.fromEntries(new URLSearchParams(await c.req.text().catch(() => "")));
const xmlOut = (c: Context, body: string, status = 200) => c.body(body, status as 200, { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" });

/** Twilio's signature, checked with the Auth Token of the account that owns this request. */
function signed(c: Context, userId: string | null, path: string, params: Record<string, string>): boolean {
  const creds = userId ? twilioCreds(userId) : null;
  if (!creds?.authToken) return false;
  if (params.AccountSid && params.AccountSid !== creds.accountSid) return false;
  const query = new URL(c.req.url).search;
  return validTwilioSignature(creds.authToken, webhookUrl(path) + query, params, c.req.header("x-twilio-signature"));
}

export function registerTelephonyPublic(api: Hono<any>) {
  api.post("/telephony/twilio/voice", async (c) => {
    const p = await form(c);
    const line = phoneNumbers.byNumber(p.To ?? "");
    if (!line || !signed(c, line.userId, "twilio/voice", p)) return c.text("Forbidden", 403);
    const loc = users.localeOf(line.userId);
    const bot = line.botId ? bots.byId(line.botId) : null;
    const logId = phoneLog.add(line.userId, { botId: bot?.id ?? null, channel: "call", direction: "in", kind: "inbound", peer: p.From || "?", line: line.number, status: "ringing", sid: p.CallSid });
    // No bot on this number, or no voice to answer with: a short sentence, and the call ends (logged, the owner is told).
    if (!bot || bot.kind !== "agent" || !line.voice || !sttFor(bot.userId) || !ttsFor(bot.userId, { botId: bot.id })) {
      phoneLog.update(logId, { status: "unanswered", ended: true });
      return xmlOut(c, twiml(`<Say>${xml(tr(loc, "Sorry, nobody can take your call right now. Please try again later."))}</Say><Hangup/>`));
    }
    const token = issueTicket({ userId: line.userId, botId: bot.id, direction: "in", peer: p.From || "?", line: line.number, purpose: "", logId, callSid: p.CallSid ?? "" });
    return xmlOut(c, twiml(`<Connect><Stream url="${xml(streamUrl())}"><Parameter name="token" value="${xml(token)}"/></Stream></Connect>`));
  });

  api.post("/telephony/twilio/sms", async (c) => {
    const p = await form(c);
    const line = phoneNumbers.byNumber(p.To ?? "");
    if (!line || !signed(c, line.userId, "twilio/sms", p)) return c.text("Forbidden", 403);
    return xmlOut(c, await smsInbound(p));
  });

  api.post("/telephony/twilio/status", async (c) => {
    const p = await form(c);
    const entry = p.CallSid ? phoneLog.bySid(p.CallSid) : null;
    if (!entry || !signed(c, entry.userId, "twilio/status", p)) return c.text("Forbidden", 403);
    const status = String(p.CallStatus ?? "");
    if (["no-answer", "busy", "failed", "canceled"].includes(status)) {
      phoneLog.update(entry.id, { status, ended: true, costCents: 0 });
      const bot = entry.botId ? bots.byId(entry.botId) : null;
      if (bot && entry.kind === "outbound") {
        rows.append(bot, { kind: "event", event: "call", text: tr(users.localeOf(entry.userId), "The call to {peer} did not go through ({status}).", { peer: entry.peer, status: tr(users.localeOf(entry.userId), status) }) }, 0);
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
    const owner = approvalCallOwner(token);
    if (!owner || !signed(c, owner, "twilio/approval", p)) return c.text("Forbidden", 403);
    return xmlOut(c, approvalCallAnswer(token, p));
  });

  api.get("/telephony/whatsapp/:hook", (c) => {
    const challenge = verifyWebhook(c.req.param("hook"), c.req.query());
    return challenge === null ? c.text("Forbidden", 403) : c.text(challenge, 200);
  });
  api.post("/telephony/whatsapp/:hook", async (c) => {
    const hook = c.req.param("hook");
    const raw = await c.req.text().catch(() => "");
    if (!signedByMeta(hook, raw, c.req.header("x-hub-signature-256"))) return c.text("Forbidden", 401);
    let payload: unknown = null;
    try { payload = JSON.parse(raw); } catch { return c.text("Bad Request", 400); }
    // Meta wants a quick 200; the messages are handled right after.
    void whatsappInbound(hook, payload);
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
    twilio: twilioView(userId), numbers: phoneNumbers.list(userId).map(({ userId: _u, ...n }) => n), rules: { ...phoneRules(userId), ownerNumberShown: ownerNumberOf(userId) },
    dnc: dnc.list(userId), whatsapp: whatsappView(userId),
    webhooks: { voice: webhookUrl("twilio/voice"), sms: webhookUrl("twilio/sms"), status: webhookUrl("twilio/status") },
  });
  api.get("/telephony", (c) => c.json(view(user(c).id)));
  api.put("/telephony/twilio", (c) => run(c, async () => { saveTwilio(user(c).id, await json(c)); return view(user(c).id); }));
  api.delete("/telephony/twilio", (c) => run(c, () => { removeTwilio(user(c).id); return view(user(c).id); }));
  api.get("/telephony/twilio/numbers", (c) => run(c, async () => ({ numbers: await listTwilioNumbers(user(c).id) })));
  api.get("/telephony/twilio/available", (c) => run(c, async () => ({ numbers: await availableTwilioNumbers(user(c).id, c.req.query("country") ?? "") })));
  api.post("/telephony/twilio/buy", (c) => run(c, async () => {
    const b = await json(c);
    // Buying is billed every month: only with the explicit confirmation the screen asks for.
    if (b.confirm !== true) throw new TelephonyError(400, "Confirm the purchase first: Twilio bills a number every month.");
    const n = await buyTwilioNumber(user(c).id, String(b.number ?? ""));
    phoneNumbers.add(user(c).id, { number: n.number, sid: n.sid, voice: n.voice, sms: n.sms });
    return view(user(c).id);
  }));
  api.post("/telephony/numbers", (c) => run(c, async () => { const b = await json(c); phoneNumbers.add(user(c).id, { ...b, number: b.number }); return view(user(c).id); }));
  api.put("/telephony/numbers/:id", (c) => run(c, async () => {
    const b = await json(c);
    const botId = typeof b.botId === "string" && b.botId ? b.botId : null;
    if (botId) { const bot = bots.owned(user(c).id, botId); if (!bot || bot.kind !== "agent") throw new TelephonyError(404, "This bot is not one of yours."); }
    phoneNumbers.assign(user(c).id, c.req.param("id"), botId);
    return view(user(c).id);
  }));
  api.delete("/telephony/numbers/:id", (c) => run(c, () => { if (!phoneNumbers.remove(user(c).id, c.req.param("id"))) throw new TelephonyError(404, "This number is not in your list."); return view(user(c).id); }));
  api.post("/telephony/numbers/:id/webhooks", (c) => run(c, async () => {
    const n = phoneNumbers.byId(user(c).id, c.req.param("id"));
    if (!n) throw new TelephonyError(404, "This number is not in your list.");
    if (!n.providerSid) throw new TelephonyError(400, "This number was typed by hand: set its webhooks in the Twilio console (addresses below).");
    await configureTwilioNumber(user(c).id, n.providerSid);
    return { ok: true };
  }));
  api.put("/telephony/rules", (c) => run(c, async () => { savePhoneRules(user(c).id, await json(c)); return view(user(c).id); }));
  api.post("/telephony/dnc", (c) => run(c, async () => { const b = await json(c); dnc.add(user(c).id, b.number, b.note); return view(user(c).id); }));
  api.delete("/telephony/dnc/:number", (c) => run(c, () => { if (!dnc.remove(user(c).id, decodeURIComponent(c.req.param("number")))) throw new TelephonyError(404, "This number is not in your list."); return view(user(c).id); }));
  api.put("/telephony/whatsapp", (c) => run(c, async () => {
    const u = user(c);
    saveWhatsApp(u.id, await json(c), (id) => bots.owned(u.id, id)?.kind === "agent");
    return view(u.id);
  }));
  api.delete("/telephony/whatsapp", (c) => run(c, () => { removeWhatsApp(user(c).id); return view(user(c).id); }));
  api.get("/telephony/log", (c) => c.json({ log: phoneLog.list(user(c).id, Number(c.req.query("limit")) || 50) }));
  api.post("/telephony/approvals/:id/call", (c) => run(c, async () => ({ ok: true, ...(await callOwnerForApproval(user(c).id, c.req.param("id"))) })));
}
