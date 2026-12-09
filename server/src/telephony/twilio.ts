import { createHmac, timingSafeEqual } from "node:crypto";
import { seal, unseal } from "../auth.js";
import { config } from "../config.js";
import { q } from "../db.js";
import { fetchProblem, guardedFetch } from "../net.js";
import { audit, clip, now } from "../store.js";
import { ACCOUNT, PHONE, reminderAccount, twilioBase, USERNAME } from "../voice/remindercall.js";

/**
 * The owner's Twilio account for the telephony channels (docs/TELEPHONIE.md): phone numbers given to bots, calls in and
 * out, SMS. It is the SAME kind of account as the reminder calls (voice/remindercall.ts), checked the same way, kept the
 * same way (sealed with the server's data key, never sent back, never shown to a model) and reached through the same test
 * seam (TWILIO_API_BASE). When the owner saved no account here, the reminder calls' one is used as it is.
 *
 * Twilio, as documented (read 9 Dec 2026):
 * - REST: HTTP Basic with the Account SID (or an API key SID) and its secret; form-encoded bodies
 *   (https://www.twilio.com/docs/usage/requests-to-twilio);
 * - numbers: GET/POST /2010-04-01/Accounts/{sid}/IncomingPhoneNumbers.json, POST …/IncomingPhoneNumbers/{PN…}.json with
 *   VoiceUrl / SmsUrl (https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource), available numbers
 *   GET …/AvailablePhoneNumbers/{country}/Local.json (https://www.twilio.com/docs/phone-numbers/api/availablephonenumberlocal-resource);
 * - calls: POST …/Calls.json (To, From, Twiml, TimeLimit, StatusCallback, Record), POST …/Calls/{CA…}.json (Twiml or
 *   Status=completed) (https://www.twilio.com/docs/voice/api/call-resource);
 * - SMS: POST …/Messages.json (To, From, Body) (https://www.twilio.com/docs/messaging/api/message-resource);
 * - webhooks are signed: X-Twilio-Signature = base64(HMAC-SHA1(Auth Token, URL + each POST parameter name and value,
 *   sorted by name)) (https://www.twilio.com/docs/usage/security#validating-requests). Only the Auth Token signs: with an
 *   API key, the owner also gives the Auth Token, used for nothing else.
 */
q.run(`CREATE TABLE IF NOT EXISTS telephony_twilio (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, account_sid TEXT NOT NULL, username TEXT NOT NULL,
  secret_enc TEXT NOT NULL, auth_token_enc TEXT, updated_at INTEGER NOT NULL)`);

export class TelephonyError extends Error { constructor(public status: 400 | 403 | 404 | 409 | 429 | 502, message: string) { super(message); } }

export interface TwilioCreds { accountSid: string; username: string; secret: string; authToken: string | null }
export interface TwilioView { connected: boolean; accountSid: string; username: string; hasSecret: boolean; hasAuthToken: boolean; fromReminder: boolean }

interface Row { account_sid: string; username: string; secret_enc: string; auth_token_enc: string | null }
const rowOf = (userId: string) => q.get<Row>("SELECT account_sid, username, secret_enc, auth_token_enc FROM telephony_twilio WHERE user_id = ?", userId);

/** The account to use: the one saved here, else the reminder calls' one. Null when none (or its secret cannot be read). */
export function twilioCreds(userId: string): TwilioCreds | null {
  const r = rowOf(userId);
  if (r) {
    const secret = unseal(r.secret_enc);
    if (!secret) return null;
    const token = r.auth_token_enc ? unseal(r.auth_token_enc) : null;
    return { accountSid: r.account_sid, username: r.username, secret, authToken: token ?? (r.username.startsWith("AC") ? secret : null) };
  }
  const rem = reminderAccount(userId);
  const secret = rem ? unseal(rem.secretEnc) : null;
  if (!rem || !secret) return null;
  return { accountSid: rem.accountSid, username: rem.username, secret, authToken: rem.username.startsWith("AC") ? secret : null };
}

export function twilioView(userId: string): TwilioView {
  const r = rowOf(userId);
  if (r) return { connected: true, accountSid: r.account_sid, username: r.username, hasSecret: true, hasAuthToken: !!r.auth_token_enc || r.username.startsWith("AC"), fromReminder: false };
  const rem = reminderAccount(userId);
  return { connected: !!rem, accountSid: rem?.accountSid ?? "", username: rem?.username ?? "", hasSecret: !!rem, hasAuthToken: !!rem?.username.startsWith("AC"), fromReminder: !!rem };
}

/** Saves the account (secrets sealed; an omitted secret keeps the saved one). */
export function saveTwilio(userId: string, b: Record<string, unknown>): TwilioView {
  const cur = rowOf(userId);
  const s = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, "") : "");
  const accountSid = s(b.accountSid) || cur?.account_sid || "";
  const username = s(b.username) || (b.username === undefined ? cur?.username : "") || accountSid;
  const secret = s(b.secret) || null;
  const authToken = s(b.authToken) || null;
  if (!ACCOUNT.test(accountSid)) throw new TelephonyError(400, "The Account SID starts with AC followed by 32 letters and digits (Twilio console).");
  if (!USERNAME.test(username)) throw new TelephonyError(400, "The key SID starts with AC or SK followed by 32 letters and digits.");
  if (!secret && !cur) throw new TelephonyError(400, "Paste the Auth Token (or the API key's secret).");
  for (const v of [secret, authToken]) if (v && v.length > 200) throw new TelephonyError(400, "Paste the Auth Token (or the API key's secret).");
  if (username.startsWith("SK") && !authToken && !cur?.auth_token_enc) throw new TelephonyError(400, "With an API key, also paste the account's Auth Token: Twilio signs its webhooks with it.");
  q.run(`INSERT INTO telephony_twilio (user_id, account_sid, username, secret_enc, auth_token_enc, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET account_sid = excluded.account_sid, username = excluded.username, secret_enc = excluded.secret_enc,
    auth_token_enc = excluded.auth_token_enc, updated_at = excluded.updated_at`,
    userId, accountSid, username, secret ? seal(secret) : cur!.secret_enc, authToken ? seal(authToken) : username.startsWith("AC") ? null : cur?.auth_token_enc ?? null, now());
  audit(userId, "apps", "Twilio account connected for telephony");
  return twilioView(userId);
}

export const removeTwilio = (userId: string) => q.run("DELETE FROM telephony_twilio WHERE user_id = ?", userId).changes > 0;

/** Twilio's address of a webhook of this server (what the owner pastes in the Twilio console, or what we set ourselves). */
export const webhookUrl = (path: string) => `${config.publicUrl}/api/telephony/${path}`;
/** The Media Streams address (wss:// on an https server). */
export const streamUrl = () => `${config.publicUrl.replace(/^http/, "ws")}/api/telephony/twilio/stream`;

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

export interface TwilioNumber { sid: string; number: string; name: string; voice: boolean; sms: boolean }
type RawNumber = { sid?: string; phone_number?: string; friendly_name?: string; capabilities?: { voice?: boolean; sms?: boolean; SMS?: boolean } };
const toNumber = (n: RawNumber): TwilioNumber | null => n.phone_number ? { sid: String(n.sid ?? ""), number: n.phone_number, name: clip(String(n.friendly_name ?? ""), 80), voice: !!n.capabilities?.voice, sms: !!(n.capabilities?.sms ?? n.capabilities?.SMS) } : null;

export function needCreds(userId: string): TwilioCreds {
  const c = twilioCreds(userId);
  if (!c) throw new TelephonyError(409, "Connect your Twilio account first (Settings → Telephony).");
  return c;
}

/** The numbers the account owns. */
export async function listTwilioNumbers(userId: string): Promise<TwilioNumber[]> {
  const j = await twilioRest<{ incoming_phone_numbers?: RawNumber[] }>(needCreds(userId), "GET", "/IncomingPhoneNumbers.json?PageSize=50");
  return (j.incoming_phone_numbers ?? []).map(toNumber).filter((n): n is TwilioNumber => !!n);
}

/** Points the number's voice and SMS webhooks at this server. */
export async function configureTwilioNumber(userId: string, sid: string): Promise<void> {
  if (!/^PN[0-9a-fA-F]{32}$/.test(sid)) throw new TelephonyError(400, "This is not a Twilio number id.");
  await twilioRest(needCreds(userId), "POST", `/IncomingPhoneNumbers/${sid}.json`, {
    VoiceUrl: webhookUrl("twilio/voice"), VoiceMethod: "POST", SmsUrl: webhookUrl("twilio/sms"), SmsMethod: "POST", StatusCallback: webhookUrl("twilio/status"), StatusCallbackMethod: "POST",
  });
}

/** Numbers Twilio offers for sale in a country (two letters), voice and SMS. */
export async function availableTwilioNumbers(userId: string, country: string): Promise<{ number: string; locality: string }[]> {
  const cc = String(country ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) throw new TelephonyError(400, "Choose a country (two letters, for example FR).");
  const j = await twilioRest<{ available_phone_numbers?: { phone_number?: string; locality?: string; region?: string }[] }>(needCreds(userId), "GET", `/AvailablePhoneNumbers/${cc}/Local.json?VoiceEnabled=true&SmsEnabled=true&PageSize=5`);
  return (j.available_phone_numbers ?? []).filter((n) => n.phone_number).map((n) => ({ number: n.phone_number!, locality: clip(String(n.locality || n.region || ""), 60) }));
}

/** Buys a number (the owner confirmed on the screen: it is billed every month by Twilio). */
export async function buyTwilioNumber(userId: string, number: string): Promise<TwilioNumber> {
  if (!PHONE.test(number)) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
  const j = await twilioRest<RawNumber>(needCreds(userId), "POST", "/IncomingPhoneNumbers.json", {
    PhoneNumber: number, VoiceUrl: webhookUrl("twilio/voice"), VoiceMethod: "POST", SmsUrl: webhookUrl("twilio/sms"), SmsMethod: "POST",
  });
  const n = toNumber(j);
  if (!n) throw new TelephonyError(502, "Twilio did not confirm the purchase.");
  audit(userId, "apps", `Twilio number bought: ${n.number}`);
  return n;
}

export async function createTwilioCall(userId: string, o: { to: string; from: string; twiml: string; timeLimitS?: number; record?: boolean; status?: boolean }): Promise<string> {
  const j = await twilioRest<{ sid?: string }>(needCreds(userId), "POST", "/Calls.json", {
    To: o.to, From: o.from, Twiml: o.twiml, TimeLimit: o.timeLimitS ? String(o.timeLimitS) : undefined, Record: o.record ? "true" : undefined,
    StatusCallback: o.status ? webhookUrl("twilio/status") : undefined, StatusCallbackMethod: o.status ? "POST" : undefined,
  });
  if (typeof j.sid !== "string") throw new TelephonyError(502, "Twilio did not confirm the call.");
  return j.sid;
}

/** Gives a live call new instructions (a transfer) or ends it. */
export async function updateTwilioCall(userId: string, sid: string, o: { twiml: string } | { end: true }): Promise<void> {
  await twilioRest(needCreds(userId), "POST", `/Calls/${sid}.json`, "twiml" in o ? { Twiml: o.twiml } : { Status: "completed" });
}

/** Starts recording a live call (after the call said it is recorded). Best effort. */
export async function recordTwilioCall(userId: string, sid: string): Promise<void> {
  await twilioRest(needCreds(userId), "POST", `/Calls/${sid}/Recordings.json`, {});
}

export async function sendTwilioSms(userId: string, o: { from: string; to: string; body: string }): Promise<string> {
  const j = await twilioRest<{ sid?: string }>(needCreds(userId), "POST", "/Messages.json", { To: o.to, From: o.from, Body: o.body });
  if (typeof j.sid !== "string") throw new TelephonyError(502, "Twilio did not confirm the message.");
  return j.sid;
}

const XML: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" };
export const xml = (s: string) => s.replace(/[<>&'"]/g, (ch) => XML[ch]);
export const twiml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
