import { turnAttended } from "../usagecaps.js";

/**
 * L185 — whether the work a bot is doing now was started by nobody (a routine, a webhook, another bot, a goal's later
 * round…), for the rule that such work never does something that cannot be undone without the owner's own yes
 * (authorize.ts). A background task is the owner's own work when the turn that started it was theirs: "send the report
 * to Camille as a background task" stays as attended as if they had asked in the chat. A task a routine started stays
 * unattended. Kept in memory: after a restart a task counts as unattended (it then asks: the safe side).
 */
const attendedTasks = new Set<string>();

/** startTask (bgtasks.ts): the helper `helperId` works for a turn that a person started, or not. */
export function noteTaskStart(helperId: string, parentId: string): void {
  if (turnAttended(parentId)) attendedTasks.add(helperId); else attendedTasks.delete(helperId);
}

/** Nobody started the work this bot is doing now. */
export const workUnattended = (botId: string): boolean => !turnAttended(botId) && !attendedTasks.has(botId);
