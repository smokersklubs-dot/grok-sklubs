/** Minimal, private-by-design projection of the real bot state for native widgets. No message, name, token or account ID. */
export const WIDGET_TTL_MS = 15 * 60_000;
export type WidgetShortcut = "bots" | "tasks" | "inbox" | "notifications";
export interface WidgetBot { kind?: string; listHidden?: boolean; primary?: boolean; unread?: number; access?: unknown }
export interface WidgetLane { thread?: number; running: boolean; awaiting?: unknown; startedAt?: number | null }
export interface WidgetLive extends WidgetLane { tasks?: WidgetLane[] }
export interface WidgetSummary {
  version: 1;
  running: number;
  waiting: number;
  unread: number;
  portraits: string[];
  updatedAt: number;
}

/** Counts active conversation lanes, not queued jobs, and never claims a completed mission. */
export function widgetSummary<B extends WidgetBot>(bots: Record<string, B>, lives: Record<string, WidgetLive>, portrait: (bot: B) => string, now: number): WidgetSummary | null {
  const visible = Object.entries(bots).filter(([, bot]) => bot.kind !== "room" && !bot.listHidden && !bot.access);
  if (!visible.length || !Number.isSafeInteger(now) || now <= 0) return null;
  let running = 0, waiting = 0, unread = 0;
  const candidates: { id: string; rank: number; since: number; primary: boolean }[] = [];
  for (const [botId, bot] of visible) {
    const live = lives[botId];
    const lanes = live?.tasks?.length ? live.tasks : live ? [live] : [];
    const unique = new Map<number, WidgetLane>();
    for (const lane of lanes) {
      const thread = lane.thread ?? 0;
      if (!Number.isSafeInteger(thread) || thread < 0) continue;
      const prev = unique.get(thread);
      if (!prev || (!prev.awaiting && lane.awaiting) || (!prev.awaiting && !prev.running && lane.running)) unique.set(thread, lane);
    }
    let rank = 0, since = 0;
    for (const lane of unique.values()) {
      if (lane.awaiting) { waiting++; rank = Math.max(rank, 2); }
      else if (lane.running) { running++; rank = Math.max(rank, 1); }
      else continue;
      since = Math.max(since, typeof lane.startedAt === "number" && Number.isFinite(lane.startedAt) ? lane.startedAt : 0);
    }
    if (Number.isSafeInteger(bot.unread) && (bot.unread ?? 0) > 0) unread = Math.min(999_999, unread + (bot.unread ?? 0));
    const id = portrait(bot);
    if (/^[a-z]+-[a-z-]+$/.test(id) && id.length <= 64) candidates.push({ id, rank, since, primary: !!bot.primary });
  }
  candidates.sort((a, b) => b.rank - a.rank || b.since - a.since || Number(b.primary) - Number(a.primary) || a.id.localeCompare(b.id));
  const active = candidates.filter((row) => row.rank > 0);
  const portraits = (active.length ? active : candidates.slice(0, 1)).slice(0, 3).map((row) => row.id);
  return { version: 1, running, waiting, unread, portraits, updatedAt: now };
}

export function parseWidgetShortcut(url: string): WidgetShortcut | null {
  const m = /^sklubot:\/\/widget\/(bots|tasks|inbox|notifications)\/?$/.exec(url);
  return m ? m[1] as WidgetShortcut : null;
}
