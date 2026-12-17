import { createHmac, timingSafeEqual } from "node:crypto";
import { unseal } from "../auth.js";
import { config } from "../config.js";
import { fetchProblem, guardedFetch } from "../net.js";
import { clip } from "../store.js";
import { PHONE, reminderAccount, twilioBase } from "../voice/remindercall.js";

/**
 * Twilio's REST API and webhook signatures for the telephony channels (docs/TELEPHONIE.md). The account itself is the
 * bot's channel (telephony/twiliochannel.ts, a `bot_channels` row of kind "twilio": secrets sealed with the data key,
 * never sent back, never shown to a model). It is the same kind of account as the reminder calls (voice/remindercall.ts),
 * checked the same way and reached through the same test seam (TWILIO_API_BASE). Nothing here buys anything: numbers
 * are bought by the owner in the Twilio console.
 *
 * Twilio, as documented (read 9 Dec 2026, checked again 17 Dec 2026):
 * - REST: HTTP Basic with the Account SID (or an API key SID) and its secret; form-encoded bodies
 *   (https://www.twilio.com/docs/usage/requests-to-twilio);
 * - numbers: GET /2010-04-01/Accounts/{sid}/IncomingPhoneNumbers.json?PhoneNumber=…, POST …/IncomingPhoneNumbers/{PN…}.json
 *   with VoiceUrl / SmsUrl / StatusCallback (https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource);
 * - calls: POST …/Calls.json (To, From, Twiml, TimeLimit, StatusCallback), POST …/Calls/{CA…}.json (Twiml or
 *   Status=completed) (https://www.twilio.com/docs/voice/api/call-resource);
 * - SMS: POST …/Messages.json (To, From, Body) (https://www.twilio.com/docs/messaging/api/message-resource);
 * - webhooks are signed: X-Twilio-Signature = base64(HMAC-SHA1(Auth Token, URL + each POST parameter name and value,
 *   sorted by name)) (https://www.twilio.com/docs/usage/security#validating-requests). Only the Auth Token signs: with an
 *   API key, the owner also gives the Auth Token, used for nothing else.
 */

export class TelephonyError extends Error { constructor(public status: 400 | 403 | 404 | 409 | 429 | 502, message: string) { super(message); } }

export interface TwilioCreds { accountSid: string; username: string; secret: string; authToken: string | null }

/** The reminder calls' account (Settings → Voice), when the owner set one: the approval calls may use it. */
export function reminderCreds(userId: string): (TwilioCreds & { from: string; to: string }) | null {
  const rem = reminderAccount(userId);
  const secret = rem ? unseal(rem.secretEnc) : null;
  if (!rem || !secret) return null;
  return { accountSid: rem.accountSid, username: rem.username, secret, authToken: rem.username.startsWith("AC") ? secret : null, from: rem.from, to: rem.to };
}

/** Twilio's address of a webhook of this server (what Sklubot sets on the number, or the owner pastes in the console). */
export const webhookUrl = (path: string) => `${config.publicUrl}/api/telephony/${path}`;
/** The Media Streams address (wss:// on an https server). */
export const streamUrl = () => `${config.publicUrl.replace(/^http/, "ws")}/api/telephony/twilio/stream`;
/** Twilio only calls public https addresses: on any other PUBLIC_URL the webhooks are left for the owner to set. */
export const publicHttps = () => /^https:\/\//.test(config.publicUrl) && !/^https:\/\/(localhost|127\.|\[::1\])/.test(config.publicUrl);

/** Twilio's signature check (see the module comment). `params`: the POST form fields (none for a GET). */
export function validTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string | undefined): boolean {
  if (!signature) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const want = Buffer.from(createHmac("sha1", authToken).update(data, "utf8").digest("base64"));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const phoneOk = (n: string) => PHONE.test(n);
/** A number written by a person (spaces, dots, 00 prefix) in E.164, or "" when it is not one. */
export function e164(raw: unknown): string {
  let s = String(raw ?? "").replace(/[\s().-]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  return PHONE.test(s) ? s : "";
}

/** One call to Twilio's REST API. Throws TelephonyError with words for the owner (English; French in telephony/i18n.ts). */
export async function twilioRest<T = Record<string, unknown>>(creds: TwilioCreds, method: "GET" | "POST", path: string, form?: Record<string, string | undefined>): Promise<T> {
  const body = form ? new URLSearchParams(Object.entries(form).filter((e): e is [string, string] => e[1] !== undefined)).toString() : undefined;
  try {
    const res = await guardedFetch(`${twilioBase()}/2010-04-01/Accounts/${creds.accountSid}${path}`, {
      method, body, signal: AbortSignal.timeout(20_000), redirect: "error",
      headers: { authorization: `Basic ${Buffer.from(`${creds.username}:${creds.secret}`).toString("base64")}`, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    });
    const j = (await res.json().catch(() => null)) as (T & { message?: unknown }) | null;
    if (!res.ok || !j) {
      if (res.status === 401 || res.status === 403) throw new TelephonyError(502, "Twilio refused the account or the key.");
      throw new TelephonyError(502, `Twilio answered ${res.status}${typeof j?.message === "string" ? `: ${clip(j.message, 160)}` : ""}.`);
    }
    return j;
  } catch (err) {
    if (err instanceof TelephonyError) throw err;
    throw new TelephonyError(502, fetchProblem(err) ?? "Twilio could not be reached. Try again in a moment.");
  }
}

export interface TwilioNumber { sid: string; number: string; voice: boolean; sms: boolean }
type RawNumber = { sid?: string; phone_number?: string; capabilities?: { voice?: boolean; sms?: boolean; SMS?: boolean } };

/** The account's own number, or null when this account does not own it (it also proves the account and key work). */
export async function findTwilioNumber(creds: TwilioCreds, number: string): Promise<TwilioNumber | null> {
  const j = await twilioRest<{ incoming_phone_numbers?: RawNumber[] }>(creds, "GET", `/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(number)}&PageSize=5`);
  const n = (j.incoming_phone_numbers ?? []).find((x) => x.phone_number === number);
  return n ? { sid: String(n.sid ?? ""), number, voice: !!n.capabilities?.voice, sms: !!(n.capabilities?.sms ?? n.capabilities?.SMS) } : null;
}

/** Points the number's voice and SMS webhooks at this server. */
export async function configureTwilioNumber(creds: TwilioCreds, sid: string): Promise<void> {
  if (!/^PN[0-9a-fA-F]{32}$/.test(sid)) throw new TelephonyError(400, "This is not a Twilio number id.");
  await twilioRest(creds, "POST", `/IncomingPhoneNumbers/${sid}.json`, {
    VoiceUrl: webhookUrl("twilio/voice"), VoiceMethod: "POST", SmsUrl: webhookUrl("twilio/sms"), SmsMethod: "POST", StatusCallback: webhookUrl("twilio/status"), StatusCallbackMethod: "POST",
  });
}

export async function createTwilioCall(creds: TwilioCreds, o: { to: string; from: string; twiml: string; timeLimitS?: number; record?: boolean; status?: boolean }): Promise<string> {
  const j = await twilioRest<{ sid?: string }>(creds, "POST", "/Calls.json", {
    To: o.to, From: o.from, Twiml: o.twiml, TimeLimit: o.timeLimitS ? String(o.timeLimitS) : undefined, Record: o.record ? "true" : undefined,
    StatusCallback: o.status ? webhookUrl("twilio/status") : undefined, StatusCallbackMethod: o.status ? "POST" : undefined,
  });
  if (typeof j.sid !== "string") throw new TelephonyError(502, "Twilio did not confirm the call.");
  return j.sid;
}

/** Gives a live call new instructions (a transfer) or ends it. */
export async function updateTwilioCall(creds: TwilioCreds, sid: string, o: { twiml: string } | { end: true }): Promise<void> {
  await twilioRest(creds, "POST", `/Calls/${sid}.json`, "twiml" in o ? { Twiml: o.twiml } : { Status: "completed" });
}

/** Starts recording a live call (after the call said it is recorded). Best effort. */
export async function recordTwilioCall(creds: TwilioCreds, sid: string): Promise<void> {
  await twilioRest(creds, "POST", `/Calls/${sid}/Recordings.json`, {});
}

export async function sendTwilioSms(creds: TwilioCreds, o: { from: string; to: string; body: string }): Promise<string> {
  const j = await twilioRest<{ sid?: string }>(creds, "POST", "/Messages.json", { To: o.to, From: o.from, Body: o.body });
  if (typeof j.sid !== "string") throw new TelephonyError(502, "Twilio did not confirm the message.");
  return j.sid;
}

const XML: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" };
export const xml = (s: string) => s.replace(/[<>&'"]/g, (ch) => XML[ch]);
export const twiml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
