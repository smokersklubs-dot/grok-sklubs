import { createHash, randomBytes } from "node:crypto";
import { decideApproval, onTurnEvent } from "../agent/loop.js";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import { intlOf } from "../lang/index.js";
import { approvals, audit, bots, clip, newId, now, rows, users } from "../store.js";
import { clearYesNo, voiceApprovable } from "../voice/callflow.js";
import { lineCreds, lineOf, ownerNumberOf, phoneLog, phoneRules, withinHours } from "./phonestore.js";
import { createTwilioCall, reminderCreds, TelephonyError, twiml, webhookUrl, xml, type TwilioCreds } from "./twilio.js";

/**
 * L154 upgraded — an approval answered on the phone (docs/TELEPHONIE.md). When the owner turned it on, an approval that
 * still waits after a few minutes rings THEIR phone (Settings → Telephony, or the reminder calls' number) from the waiting
 * bot's own line (or the reminder calls' account when that bot has no line); a
 * voice reads the request and they answer « oui » / « non », or 1 / 2 on the keypad.
 *
 *  - The answer counts only on the call we placed: the Gather's callback carries a one-time token (only its hash is kept)
 *    bound to that approval and to that call's id, valid 10 minutes, used once, and Twilio's signature is checked.
 *  - Only cards a spoken answer may settle at all (voice/callflow.ts voiceApprovable): never the floor (irreversible,
 *    second factor), a payment, a deletion, the vault or the owner's computer — those stay on the screen.
 *  - Speech counts only as a clear « oui » / « non » (clearYesNo); anything else is asked once more, then left to the app.
 *  - Nothing is lost when the phone does not answer: the card, the push notification and the other channels keep it.
 *  - At most one call per approval, 6 a day, inside the owner's allowed hours.
 */
// Table approval_calls: migration 52 (migrations/052-telephony.ts).

export const APPROVAL_CALLS_PER_DAY = 6;
const TOKEN_MS = 10 * 60_000;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
/** Test seam: what settles the approval. */
export const approvalCallDeps = { decide: (userId: string, approvalId: string, allow: boolean) => decideApproval(userId, approvalId, allow ? "allow" : "deny") };

function cardOf(approvalId: string) {
  const a = approvals.byId(approvalId);
  const row = a ? rows.get(a.botId, a.generation, a.seq) : null;
  const card = row?.body.kind === "card" && row.body.card.type === "approval" ? row.body.card : null;
  return a && card ? { a, card } : null;
}

/** The TwiML read on the owner's phone: the request, then « oui = 1, non = 2 », asked twice. */
function gather(locale: string, token: string, text: string): string {
  const lang = intlOf(locale as never, "en-US");
  const action = `${webhookUrl("twilio/approval")}?t=${token}`;
  const g = `<Gather input="dtmf speech" numDigits="1" timeout="8" speechTimeout="auto" language="${lang}" hints="${xml(tr(locale, "yes, no"))}" action="${xml(action)}" method="POST"><Say language="${lang}">${xml(text)}</Say></Gather>`;
  return twiml(`${g}<Say language="${lang}">${xml(tr(locale, "No answer: the request stays in the app."))}</Say>`);
}

/** Rings the owner about one waiting approval. Throws TelephonyError when it cannot (the reason in English). */
export async function callOwnerForApproval(userId: string, approvalId: string, t = now()): Promise<{ sid: string }> {
  const found = cardOf(approvalId);
  if (!found || found.a.userId !== userId || found.a.status !== "pending") throw new TelephonyError(404, "This request was already answered.");
  if (!voiceApprovable(found.card, true)) throw new TelephonyError(409, "This request can only be answered on the screen.");
  const to = ownerNumberOf(userId);
  // From the waiting bot's own line, else the reminder calls' account (Settings → Voice).
  const line = lineOf(found.a.botId, "voice"), own = line ? lineCreds(line.botId) : null, rem = reminderCreds(userId);
  const creds: TwilioCreds | null = own ?? rem;
  const from = own && line ? line.number : rem?.from ?? "";
  if (!to || !from || !creds) throw new TelephonyError(409, "Connect Twilio and set your own number first (Settings → Telephony).");
  if (!withinHours(phoneRules(userId), t)) throw new TelephonyError(409, "Outside the hours you allow for calls and SMS (Settings → Telephony).");
  if (q.get("SELECT 1 FROM approval_calls WHERE approval_id = ?", approvalId)) throw new TelephonyError(429, "Your phone was already called about this request.");
  const today = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM approval_calls WHERE user_id = ? AND created_at > ?", userId, t - 86_400_000)!.n;
  if (today >= APPROVAL_CALLS_PER_DAY) throw new TelephonyError(429, "6 approval calls were already placed in the last 24 hours: no more today.");
  const bot = bots.byId(found.a.botId);
  const loc = users.localeOf(userId);
  const token = randomBytes(24).toString("base64url");
  const id = newId("ac");
  q.run("INSERT INTO approval_calls (id, token_hash, approval_id, user_id, status, created_at, expires_at) VALUES (?, ?, ?, ?, 'calling', ?, ?)", id, hash(token), approvalId, userId, t, t + TOKEN_MS);
  const text = tr(loc, "Hello, this is {bot} from Sklubot. I need your approval: {title}. Say yes or press 1. Say no or press 2.", { bot: bot?.name ?? "Sklubot", title: clip(found.card.title.replace(/[*_`#]/g, ""), 200) });
  const logId = phoneLog.add(userId, { botId: bot?.id ?? null, channel: "call", direction: "out", kind: "approval", peer: to, line: from, purpose: clip(found.card.title, 200), status: "dialing" });
  try {
    const sid = await createTwilioCall(creds, { to, from, twiml: gather(loc, token, text), timeLimitS: 120, status: true });
    q.run("UPDATE approval_calls SET call_sid = ? WHERE id = ?", sid, id);
    phoneLog.update(logId, { sid });
    audit(userId, "channel", `${bot?.name ?? "Sklubot"}: your phone is called about an approval`, bot?.id ?? null);
    return { sid };
  } catch (err) {
    q.run("UPDATE approval_calls SET status = 'failed' WHERE id = ?", id);
    phoneLog.update(logId, { status: "failed" });
    throw err;
  }
}

/**
 * The accounts that may have placed the call this Gather callback is for (its token): the waiting bot's line, else the
 * reminder calls' account — so the route checks Twilio's signature with their Auth Token. Empty for an unknown token.
 */
export function approvalCallSigners(token: string): TwilioCreds[] {
  const r = q.get<{ user_id: string; approval_id: string }>("SELECT user_id, approval_id FROM approval_calls WHERE token_hash = ?", hash(String(token ?? "")));
  if (!r) return [];
  const a = approvals.byId(r.approval_id);
  const own = a && a.userId === r.user_id ? lineCreds(a.botId) : null;
  return [own, reminderCreds(r.user_id)].filter((c): c is TwilioCreds => !!c);
}

/** The owner answered on the phone (Twilio's Gather callback, signature already checked). Returns the TwiML to play. */
export function approvalCallAnswer(token: string, p: Record<string, string>, t = now()): string {
  const r = q.get<{ id: string; approval_id: string; user_id: string; call_sid: string | null; status: string; tries: number; expires_at: number; used_at: number | null }>("SELECT * FROM approval_calls WHERE token_hash = ?", hash(String(token ?? "")));
  const loc = r ? users.localeOf(r.user_id) : "en";
  const lang = intlOf(loc as never, "en-US");
  const say = (s: string) => twiml(`<Say language="${lang}">${xml(tr(loc, s))}</Say><Hangup/>`);
  if (!r || r.used_at || r.expires_at < t || !r.call_sid || r.call_sid !== p.CallSid) return say("This request was already answered.");
  const found = cardOf(r.approval_id);
  if (!found || found.a.status !== "pending" || !voiceApprovable(found.card, true)) { q.run("UPDATE approval_calls SET used_at = ?, status = 'gone' WHERE id = ?", t, r.id); return say("This request was already answered."); }
  const digit = String(p.Digits ?? "");
  const speech = String(p.SpeechResult ?? "").trim();
  // A number or a simultaneous voice and keypad answer can change the terms of
  // the request. Retire this phone ticket without deciding the original card.
  if ((speech && digit) || /[\p{N}\p{Sc}%]/u.test(speech)) {
    q.run("UPDATE approval_calls SET used_at = ?, status = 'unclear' WHERE id = ?", t, r.id);
    return say("I'll leave the request in the app: answer it whenever you like.");
  }
  const answer = digit === "1" ? "yes" : digit === "2" ? "no" : clearYesNo(speech);
  if (!answer) {
    if (r.tries >= 1) { q.run("UPDATE approval_calls SET used_at = ?, status = 'unclear' WHERE id = ?", t, r.id); return say("I'll leave the request in the app: answer it whenever you like."); }
    q.run("UPDATE approval_calls SET tries = tries + 1 WHERE id = ?", r.id);
    const bot = bots.byId(found.a.botId);
    return gather(loc, token, tr(loc, "I did not get that. {title}: say yes or press 1, say no or press 2.", { title: clip(found.card.title.replace(/[*_`#]/g, ""), 200), bot: bot?.name ?? "" }));
  }
  q.run("UPDATE approval_calls SET used_at = ?, status = ? WHERE id = ?", t, answer, r.id);
  approvalCallDeps.decide(r.user_id, r.approval_id, answer === "yes");
  audit(r.user_id, "channel", `Approval answered by phone (${answer === "yes" ? "yes" : "no"})`, found.a.botId);
  return say(answer === "yes" ? "Noted, it is approved. Goodbye." : "Noted, it is refused. Goodbye.");
}

/** Rings the owner when an approval still waits after their delay (Settings → Telephony). Called once at start. */
export function startApprovalCalls() {
  onTurnEvent((e) => {
    if (e.type !== "waiting" || !e.approvalId) return;
    const rules = phoneRules(e.bot.userId);
    if (!rules.approvalCalls) return;
    const id = e.approvalId, userId = e.bot.userId;
    setTimeout(() => {
      const a = approvals.byId(id);
      if (!a || a.status !== "pending") return;
      callOwnerForApproval(userId, id).catch((err) => { if (!(err instanceof TelephonyError) || err.status === 502) console.error("[approval call]", (err as Error).message); });
    }, rules.approvalCallDelayMin * 60_000).unref();
  });
}
