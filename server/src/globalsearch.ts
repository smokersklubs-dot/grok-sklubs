import { listFiles } from "./computer.js";
import { routines } from "./routines.js";
import { bots } from "./store.js";

/**
 * OBT-088 (docs/cleanroom/11-openbot.md) — the global search also finds routines and files, not only messages.
 *
 * Only the caller's OWN bots are looked at (bots.list): a bot shared with them by someone else, or closed to them, never
 * adds a result. Routines match on their name or instructions; files on their name, in each bot's own folder (a few
 * levels deep, a bounded number of entries so a huge folder cannot stall the search).
 */
export interface RoutineHit { routineId: string; botId: string; botName: string; name: string; enabled: boolean }
export interface FileHit { botId: string; botName: string; path: string; size: number; modifiedAt: number; dir: boolean }
const MAX_HITS = 20, MAX_DEPTH = 3, MAX_ENTRIES_PER_BOT = 800;
const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function searchRoutines(userId: string, query: string): RoutineHit[] {
  const needle = norm(query.trim()), out: RoutineHit[] = [];
  if (needle.length < 2) return out;
  for (const bot of bots.list(userId)) {
    for (const r of routines.forBot(bot.id)) {
      if (!norm(r.name).includes(needle) && !norm(r.prompt).includes(needle)) continue;
      out.push({ routineId: r.id, botId: bot.id, botName: bot.name, name: r.name, enabled: r.enabled });
      if (out.length >= MAX_HITS) return out;
    }
  }
  return out;
}

export function searchFiles(userId: string, query: string): FileHit[] {
  const needle = norm(query.trim()), out: FileHit[] = [];
  if (needle.length < 2) return out;
  for (const bot of bots.list(userId)) {
    if (bot.kind !== "agent") continue;
    let seen = 0;
    const walk = (rel: string, depth: number) => {
      let entries;
      try { entries = listFiles(bot.id, rel); } catch { return; } // a folder that cannot be read adds nothing
      for (const e of entries) {
        if (out.length >= MAX_HITS || ++seen > MAX_ENTRIES_PER_BOT) return;
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (norm(e.name).includes(needle)) out.push({ botId: bot.id, botName: bot.name, path, size: e.size, modifiedAt: e.modifiedAt, dir: e.dir });
        if (e.dir && depth < MAX_DEPTH && !e.name.startsWith(".")) walk(path, depth + 1);
      }
    };
    walk("", 0);
    if (out.length >= MAX_HITS) break;
  }
  return out;
}
