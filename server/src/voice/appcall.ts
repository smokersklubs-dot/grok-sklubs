import type { BuiltinTool } from "../agent/tools.js";
import { localizeVars } from "../lang/index.js";
import type { ToolSpec } from "../llm/types.js";
import { sendPush } from "../push.js";
import { audit, clip, now, users } from "../store.js";

/**
 * « Un bot t'appelle dans l'appli »: a bot rings its OWNER in the Sklubot phone app, for an in-app voice call (the same call
 * as the phone button of a chat, mobile/src/voice). Only the owner, never anyone else; refused in a turn that read outside
 * content; at most one ring every 10 minutes and 5 a day per account; held back by the owner's quiet hours, the « Appels »
 * switch of the notification settings and a chat on mute (push.ts sendPush decides, like every other notification).
 *
 * How the phone rings (docs/STORES.md, « Appels entrants »):
 * - Android: a data-only push; the app shows an incoming-call notification on its « Appels » channel, full-screen over the
 *   lock screen only when Android grants USE_FULL_SCREEN_INTENT (Android 14+: calling and alarm apps; the store build does
 *   not ask for it unless SKLUBOT_FULL_SCREEN_CALLS=1), otherwise a heads-up notification with « Répondre » / « Refuser ».
 * - iOS: a « time-sensitive » notification (interruption level, entitlement in app.config.ts) with « Répondre ». No VoIP
 *   push: Apple requires every VoIP push to report a CallKit call, and the app has no CallKit call screen.
 * Answering opens the chat and starts the call; nothing is recorded unless the owner answers.
 */
export const MIN_GAP_MS = 10 * 60_000;
export const PER_DAY = 5;
const rings = new Map<string, number[]>();

const FR: Record<string, string> = {
  "{bot} is calling you": "{bot} t'appelle",
  "Tap to answer in the app.": "Touche pour répondre dans l'appli.",
};

/** Rings the owner's app. Returns how many phones (or browsers) were told; throws with a reason for the bot. */
export async function ringOwnerApp(userId: string, bot: { id: string; name: string }, reason: string, t = now()): Promise<number> {
  const recent = (rings.get(userId) ?? []).filter((x) => x > t - 86_400_000);
  if (recent.length && t - recent[recent.length - 1] < MIN_GAP_MS) throw new Error("You rang your owner less than 10 minutes ago: wait before ringing again, or write in the chat.");
  if (recent.length >= PER_DAY) throw new Error("You already rang your owner 5 times in the last 24 hours: write in the chat instead.");
  const loc = users.localeOf(userId);
  const body = clip(reason.replace(/\s+/g, " ").trim(), 200) || localizeVars(loc, "Tap to answer in the app.", FR, {});
  const sent = await sendPush(userId, { kind: "call", title: localizeVars(loc, "{bot} is calling you", FR, { bot: bot.name }), body, botId: bot.id, tag: `call-${bot.id}` });
  recent.push(t);
  rings.set(userId, recent);
  audit(userId, "channel", `${bot.name}: rang you in the app (${sent ? "delivered" : "not delivered"})`, bot.id);
  return sent;
}

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });

export const appCallTools: BuiltinTool[] = [{
  spec: {
    name: "call_owner_in_app",
    description: "Ring your owner in the Sklubot phone app so they can talk with you by voice (an in-app call they answer or refuse). Only your owner. Use it only when they asked you to call them, or for something they said is urgent; otherwise write in the chat. At most one ring every 10 minutes and 5 a day. Their quiet hours and notification settings may hold it back.",
    inputSchema: obj({ reason: { type: "string", description: "One short line shown on the ringing screen: why you are calling" } }),
  },
  group: "reach", activity: "messaging", label: "Calling you in the app", audited: true,
  run: async (a, c) => {
    if (c.tainted) return { isError: true, content: "Refused: this turn read outside content (a page, a mail…), which cannot make your owner's phone ring. Tell them in the chat instead." };
    if (c.bot.userId !== c.user.id) return { isError: true, content: "Only the bot's owner can be called." };
    try {
      const n = await ringOwnerApp(c.user.id, { id: c.bot.id, name: c.bot.name }, String(a.reason ?? ""));
      return n
        ? { content: "Your owner's app is ringing. If they answer, the call starts in this chat; if not, write to them here.", summary: "rang the owner in the app" }
        : { content: "The ring did not reach your owner (no phone app with notifications, quiet hours, calls turned off, or this chat on mute). Write to them in the chat instead.", summary: "ring not delivered" };
    } catch (err) {
      return { isError: true, content: (err as Error).message };
    }
  },
}];
