/**
 * OpenClaw A6 — three messages sent in a row are answered in ONE turn (our own code).
 *
 * When the bot is free, the owner's message no longer starts its turn at the very instant it arrives: it waits
 * burstMs() (CHAT_BURST_MS, 1.5 s by default) for the next one. Every message that arrives within that wait — for the
 * same conversation — joins it, and the turn starts once nothing more came for burstMs(), or BURST_MAX_MS after the first
 * (so a long burst never keeps the bot waiting). Each message is still its own row in the chat; only the turn is shared.
 * A voice message, a forced skill or a goal starts at once (they carry their own settings). While the bot already works,
 * nothing changes: the messages join the running turn as notes (steering.ts).
 * Under the test runner (NODE_TEST_CONTEXT) the wait is 0 unless CHAT_BURST_MS says otherwise, so a test's turn starts at once.
 */
import type { Trigger } from "./turn-request.js";

export const BURST_MAX_MS = 5000;
export function burstMs(): number {
  const n = Number(process.env.CHAT_BURST_MS);
  if (process.env.CHAT_BURST_MS !== undefined && Number.isFinite(n) && n >= 0) return Math.min(n, BURST_MAX_MS);
  return process.env.NODE_TEST_CONTEXT ? 0 : 1500;
}

type UserTrigger = Extract<Trigger, { kind: "user" }>;
interface Held { trigger: UserTrigger; firstAt: number; timer: NodeJS.Timeout; enqueue: (botId: string, t: Trigger) => void; botId: string }
const held = new Map<string, Held>();

/** Starts the turn for an owner's message now, or after the burst wait with the messages that follow it. */
export function holdForBurst(botId: string, trigger: UserTrigger, enqueue: (botId: string, t: Trigger) => void) {
  const key = `${botId}~${trigger.thread ?? 0}`;
  const h = held.get(key);
  const ms = burstMs();
  if (!ms || trigger.voice || trigger.skill || trigger.goal || trigger.member || trigger.api) {
    if (h) flush(key);
    enqueue(botId, trigger);
    return;
  }
  if (h) {
    clearTimeout(h.timer);
    h.trigger = { ...h.trigger, text: `${h.trigger.text}\n\n${trigger.text}`, attachments: [...(h.trigger.attachments ?? []), ...(trigger.attachments ?? [])], channel: h.trigger.channel ?? trigger.channel };
    h.timer = later(key, Math.max(0, Math.min(ms, h.firstAt + BURST_MAX_MS - Date.now())));
    return;
  }
  held.set(key, { trigger, firstAt: Date.now(), timer: later(key, ms), enqueue, botId });
}

function later(key: string, ms: number) { const t = setTimeout(() => flush(key), ms); t.unref?.(); return t; }
function flush(key: string) {
  const h = held.get(key);
  if (!h) return;
  held.delete(key);
  clearTimeout(h.timer);
  h.enqueue(h.botId, h.trigger);
}
/** Whether a message waits for its burst in this conversation (tests, the live state). */
export const burstWaiting = (botId: string, thread = 0) => held.has(`${botId}~${thread}`);
