import { tr } from "../i18n.js";
import { bots, rows, users, type BotRecord } from "../store.js";

/**
 * OBT-183 (docs/cleanroom/11-openbot.md) — a short pause between the owner's approval and the actual send of an e-mail.
 *
 * Once approved, mail_send does not leave at once: the chat shows « Envoi dans 5 s » with « Annuler l'envoi ». A click in
 * that window stops the send for good (the tool tells the bot nothing was sent); no click, and the message leaves exactly
 * as approved. The pause lives in memory: after a restart the pending send is simply gone, nothing leaves by itself.
 * Nothing here asks less than before — the approval card, the fingerprint check and the sent proof are untouched.
 */
export const SEND_HOLD_MS = 5_000;
/** Under the test runner the pause is off unless a test sets it (like chatburst.ts). */
let holdMs = process.env.NODE_TEST_CONTEXT ? 0 : SEND_HOLD_MS;
/** Tests shorten the pause (0 = no pause, no chat line). */
export const setSendHoldMs = (ms: number) => { holdMs = ms; };

const pending = new Map<string, { botId: string; stop: () => void }>();
let n = 0;

/** Shows the pause and waits it out. True when the owner cancelled: the caller must not send. */
export async function holdSend(bot: BotRecord, to: string, thread?: number, at = Date.now()): Promise<boolean> {
  if (holdMs <= 0) return false;
  const id = `hold_${at.toString(36)}_${++n}`, locale = users.localeOf(bot.userId), sec = Math.round(holdMs / 1000);
  const text = to ? tr(locale, "Sending the email to {to} in {n} s.", { to, n: sec }) : tr(locale, "Sending the email in {n} s.", { n: sec });
  const body = { kind: "notice" as const, tone: "info" as const, text };
  const row = rows.append(bot, { ...body, action: { kind: "hold", holdId: id, status: "pending", expiresAt: at + holdMs } }, thread || undefined);
  const cancelled = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), holdMs);
    pending.set(id, { botId: bot.id, stop: () => { clearTimeout(timer); resolve(true); } });
  });
  pending.delete(id);
  const now = bots.byId(bot.id);
  if (now && now.generation === row.generation) rows.rewrite(now, row.generation, row.seq, { ...body, action: { kind: "hold", holdId: id, status: cancelled ? "cancelled" : "sent", expiresAt: at + holdMs } });
  return cancelled;
}

/** « Annuler l'envoi »: false when the pause is over (the message left) or never existed. */
export function cancelHold(botId: string, holdId: string): boolean {
  const p = pending.get(holdId);
  if (!p || p.botId !== botId) return false;
  p.stop();
  return true;
}

/** What the bot reads when the owner stopped the send. */
export const HOLD_CANCELLED = "The owner cancelled this send during the pause before sending: nothing was sent. Do not send it again unless they ask.";
