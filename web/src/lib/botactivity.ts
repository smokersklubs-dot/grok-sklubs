/**
 * L146 « filtre d'activité dans la liste des bots » (pure, tested in scripts/bot-activity.test.mjs): which bots of the
 * sidebar to show — every bot, those at work, those waiting for you (a question, an approval or an unread reply) or those
 * at rest. A bot that waits for you counts there even while it works, so nothing it asks is hidden.
 * « Non lus » (docs/cleanroom/11-openbot.md, OBT-086) is a view of its own: only the bots with a reply not read yet,
 * whatever else they are doing (they are also counted under « T'attendent »).
 */
export type BotActivity = "working" | "waiting" | "idle";
export type ActivityFilter = "all" | "unread" | BotActivity;
export const ACTIVITY_FILTERS: ActivityFilter[] = ["all", "unread", "waiting", "working", "idle"];

interface LiveLike { running: boolean; awaiting: unknown; tasks?: readonly { running: boolean; awaiting: unknown }[] }
const working = (live: LiveLike | undefined) => !!live && (live.running || !!live.tasks?.some(t => t.running));
const waiting = (bot: BotLike, live: LiveLike | undefined) => bot.unread > 0 || !!live?.awaiting || !!live?.tasks?.some(t => t.awaiting);
interface BotLike { id: string; unread: number }

export function activityOf(bot: BotLike, live: LiveLike | undefined): BotActivity {
  if (waiting(bot,live)) return "waiting";
  if (working(live)) return "working";
  return "idle";
}

// Filters are independent: an agent can work on one task while another waits for approval.
export const matches = (bot: BotLike, live: LiveLike | undefined, f: ActivityFilter) => f === "all" || (f === "unread" ? bot.unread > 0 : f === "working" ? working(live) : f === "waiting" ? waiting(bot,live) : !working(live) && !waiting(bot,live));

export function activityCounts(bots: BotLike[], live: Record<string, LiveLike | undefined>): Record<ActivityFilter, number> {
  const n: Record<ActivityFilter, number> = { all: bots.length, unread: 0, waiting: 0, working: 0, idle: 0 };
  for (const b of bots) for (const f of ACTIVITY_FILTERS) if (f !== "all" && matches(b,live[b.id],f)) n[f]++;
  return n;
}

/** The filter bar shows from this many bots in the list (below, the list fits on screen anyway). */
export const FILTER_FROM = 4;
export const parseFilter = (v: unknown): ActivityFilter => (ACTIVITY_FILTERS.includes(v as ActivityFilter) ? (v as ActivityFilter) : "all");
