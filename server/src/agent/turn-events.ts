import { getLive } from "../bus.js";
import { pushLater, pushReplyIfAway } from "../push.js";
import { paused, settings, type BotRecord, type UserRecord } from "../store.js";
import { threadOf, type Trigger } from "./turn-request.js";
import { saysNothingNew } from "./routineframe.js";
import { stripLeakedReasoning } from "../llm/thinktags.js";

// Shared event listeners and outcome notifications for API and subscription turns.
/** Things other parts of the server want to hear about (e.g. to pass them on to a phone). */
/** `approvalId`/`tool`: the approval a "waiting" event is about (a phone channel may answer it, except payments and file writes). */
export type TurnEvent = { type: "reply"; bot: BotRecord; text: string; /** a routine run's result (routinedelivery.ts phonesWanted) */ runId?: string } | { type: "waiting"; bot: BotRecord; text: string; approvalId?: string; tool?: string };
const listeners: ((e: TurnEvent) => void)[] = [];
export const onTurnEvent = (fn: (e: TurnEvent) => void) => { listeners.push(fn); };
export const tell = (e: TurnEvent) => { for (const fn of listeners) { try { fn(e); } catch (err) { console.error("[turn event]", err); } } };
// A bot that needs the user (approval, question, hand on its screen, a secret) also reaches their phone and desktop.
onTurnEvent((e) => { if (e.type === "waiting") pushLater(e.bot.userId, { kind: "needs", title: e.bot.name, body: e.text, botId: e.bot.id }); });

/** After a turn: a routine's result goes out as a push only when it says something new (a quiet run posts nothing anywhere); a reply to the user, or a report passed on to them, only when they are away from the computer. */
export function pushOutcome(bot: BotRecord, user: UserRecord, trigger: Trigger, said: string) {
  if (!said || paused.get(bot.id)) return;
  if (trigger.kind === "routine" && saysNothingNew(said)) return;
  if (trigger.kind === "routine") pushLater(user.id, { kind: "routine", title: `${bot.name} · ${trigger.name}`, body: stripLeakedReasoning(said), botId: bot.id });
  else if (trigger.kind === "user" && trigger.channel !== "telegram") pushReplyIfAway(user.id, { kind: "reply", title: bot.name, body: said, botId: bot.id }, getLive(bot.id).startedAt); // L151 (notifyrules.ts)
  // The end of work handed to a teammate, a helper or a background task: the bot (never a helper itself) passes the
  // report on to the owner in its main chat. The work was long whatever this last short turn took, so its length is not judged.
  else if ((trigger.kind === "bot" || trigger.kind === "system") && trigger.report && bot.kind === "agent" && !bot.parentId && !threadOf(trigger)) pushReplyIfAway(user.id, { kind: "reply", title: bot.name, body: said, botId: bot.id }, null);
}

export function noteCheckinOutcome(userId: string, spoke: boolean) {
  const cur = settings.checkins(userId);
  settings.saveCheckins(userId, { ...cur, quietStreak: spoke ? 0 : cur.quietStreak + 1 });
}

