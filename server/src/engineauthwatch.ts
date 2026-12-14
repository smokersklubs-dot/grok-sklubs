import { emit } from "./bus.js";
import { tr } from "./i18n.js";
import { intlOf } from "./lang/index.js";
import { botModelRef } from "./modelhealth.js";
import { pushLater } from "./push.js";
import { routines } from "./routines.js";
import { bots, rows, users } from "./store.js";
import { engineOf, engineStatus, isEngineRef } from "./agent/engine.js";
import type { Engine, EngineStatus } from "./shared.js";
import type { BotRecord } from "./store.js";

/**
 * L190 — « un bot de nuit ne s'arrête pas en silence ». A bot that thinks with a subscription (Claude Code or Codex,
 * signed in on its own computer) cannot run its routine once that sign-in is gone: the provider ended the session, the
 * password changed, the subscription lapsed. Shortly before a scheduled run (LEAD_MIN), the server asks the tool on the
 * bot's computer whether it is still signed in; when it says no, the owner gets ONE warning per bot every WARN_EVERY_MS,
 * in the bot's chat and on their phone, while there is still time to sign in again. "Could not tell" (computer off,
 * tool missing) says nothing. (Idea from the Hermes Agent update of 07/12/2026; our own code.)
 */
export const LEAD_MIN = 30;
export const WARN_EVERY_MS = 12 * 3600_000;
const warned = new Map<string, number>();
const checked = new Set<string>();

let status: (bot: BotRecord, engine: Engine) => Promise<EngineStatus[]> = engineStatus;
/** Tests: the sign-in check without a Linux computer. */
export const setStatusCheck = (fn: typeof status) => { status = fn; };
export const resetEngineWatch = () => { warned.clear(); checked.clear(); };

const PROVIDER: Record<Engine, string> = { "claude-code": "Claude", codex: "ChatGPT", acp: "ACP" };

/** One pass over the routines due within LEAD_MIN (scheduler.ts dueEntries). Returns the bots warned. */
export async function checkEngineSignIns(due: [string, number][], at = Date.now()): Promise<string[]> {
  const out: string[] = [];
  for (const [routineId, dueAt] of due) {
    if (dueAt < at || dueAt - at > LEAD_MIN * 60_000) continue;
    const key = `${routineId}@${dueAt}`;
    if (checked.has(key)) continue;
    checked.add(key);
    if (checked.size > 5000) checked.clear();
    const r = routines.byId(routineId);
    const bot = r && r.enabled ? bots.byId(r.botId) : null;
    if (!r || !bot || bot.kind !== "agent") continue;
    const ref = botModelRef(bot);
    if (!isEngineRef(ref)) continue;
    if ((warned.get(bot.id) ?? 0) > at - WARN_EVERY_MS) continue;
    const engine = engineOf(ref);
    let signedIn: boolean | null = null;
    try { signedIn = (await status(bot, engine)).find((s) => s.engine === engine)?.signedIn ?? null; } catch { signedIn = null; }
    if (signedIn !== false) continue;
    warned.set(bot.id, at);
    const loc = users.localeOf(bot.userId);
    const tz = r.timezone || "UTC";
    let time = "";
    try { time = new Intl.DateTimeFormat(intlOf(loc), { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(dueAt)); } catch { time = new Date(dueAt).toISOString().slice(11, 16); }
    const text = tr(loc, "⚠️ {bot} cannot run its routine “{routine}” at {time}: its {provider} connection has ended. Sign in again in Settings → My AI accounts.", { bot: bot.name, routine: r.name, time, provider: PROVIDER[engine] });
    rows.append(bot, { kind: "notice", tone: "warn", text });
    emit(bot.userId, { type: "routines", botId: bot.id });
    pushLater(bot.userId, { kind: "needs", title: bot.name, body: text, botId: bot.id, tag: `engine-signin-${bot.id}` });
    out.push(bot.id);
  }
  return out;
}
