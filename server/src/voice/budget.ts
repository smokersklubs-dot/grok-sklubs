import { bots } from "../store.js";
import { overBudget } from "../usage.js";
import { blockingCap } from "../usagecaps.js";

/** Uses the existing ledger and cap modes. This stops further work; it is not an in-flight cost reservation. */
export function voiceBudgetBlock(userId: string, botId?: string | null, attended = true): string | null {
  const bot = botId ? bots.byId(botId) : null;
  if (botId && (!bot || bot.userId !== userId)) return "voice_owner";
  if (overBudget(userId)) return "monthly_budget";
  const scope = bot ?? { id: "", userId, parentId: null };
  return blockingCap(scope, attended) ? "usage_cap" : null;
}
export function assertVoiceBudget(userId: string, botId?: string | null, attended = true): void {
  const reason = voiceBudgetBlock(userId, botId, attended);
  if (reason) throw new Error(`Voice stopped: ${reason}`);
}
