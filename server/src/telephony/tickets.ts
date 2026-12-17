import { randomBytes } from "node:crypto";

/** One-time tickets for a call's Media Stream (telephony/phonebridge.ts): kept apart so the bot tools load light. */
export interface StreamTicket {
  userId: string; botId: string; direction: "in" | "out"; peer: string; line: string; purpose: string; logId: string;
  /** The call the ticket was made for: a stream that names another call is refused. Empty for an outgoing call (set once Twilio answers). */
  callSid: string;
}
const tickets = new Map<string, StreamTicket & { expiresAt: number }>();
const TICKET_MS = 2 * 60_000;
/** A one-time ticket for one call's stream (in memory: a restart drops the calls anyway). */
export function issueTicket(t: StreamTicket): string {
  const token = randomBytes(24).toString("base64url");
  const at = Date.now();
  for (const [k, v] of tickets) if (v.expiresAt < at) tickets.delete(k);
  tickets.set(token, { ...t, expiresAt: at + TICKET_MS });
  return token;
}
/** Uses a ticket once; null when unknown, expired, or made for another call. */
export function takeTicket(token: unknown, callSid: string): StreamTicket | null {
  const t = typeof token === "string" ? tickets.get(token) : undefined;
  if (!t) return null;
  tickets.delete(token as string);
  if (t.expiresAt < Date.now() || (t.callSid && t.callSid !== callSid)) return null;
  return { ...t, callSid };
}
/** An outgoing call's ticket learns its call id once Twilio created the call. */
export function bindTicket(token: string, callSid: string) { const t = tickets.get(token); if (t) t.callSid = callSid; }

