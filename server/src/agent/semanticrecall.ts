import { memories, settings, type BotRecord } from "../store.js";
import { memoryPrefs } from "./memoryprefs.js";
import { RECALL_POOL, RECALL_QUERY_CHARS, setMeaningRecall, turnUserMessage } from "./recall.js";
import { semanticRank } from "./semantic.js";

/**
 * Automatic recall by meaning (OpenClaw C5, MEM0 « Lecture, l. 67 »): until now « Mémoire par le sens » (semantic.ts, an
 * option, OFF by default) only served memory_search. When the owner switched it on, the notes closest in meaning to the
 * message the owner just typed are now computed BEFORE the turn's prompt is built (loop.ts and engine.ts await
 * prepareMeaningRecall), and the automatic recall fuses them with its keyword ranking (recall.ts recallForTurn,
 * fuseRankings); pickMemories (prompt.ts) counts them as relevant too. So « ma voiture » brings back « la Clio » by itself.
 *
 * Off (the default), the memory tools off for this bot, « Rappel automatique » off, a turn the owner did not type
 * (a routine, a webhook, another bot…), no provider, or any error: nothing is computed and the recall is keyword-only,
 * as before. One embeddings call per new message (the notes' vectors are kept: semantic.ts); the same message is never
 * embedded twice. The notes' text goes to the provider the owner chose for this option (Settings → Memory says so).
 */
export const MEANING_TOP = 8;
const cache = new Map<string, { key: string; ids: string[] }>();

export async function prepareMeaningRecall(bot: BotRecord): Promise<string[]> {
  try {
    if (!memoryPrefs.semantic(bot.userId) || bot.disabledTools.includes("memory") || !settings.memory(bot.userId).autoRecall) { cache.delete(bot.id); return []; }
    const msg = turnUserMessage(bot);
    if (!msg) { cache.delete(bot.id); return []; }
    const hit = cache.get(bot.id);
    if (hit?.key === msg.key) return hit.ids;
    const close = await semanticRank(bot, msg.text.slice(0, RECALL_QUERY_CHARS), memories.usable(bot.id, RECALL_POOL));
    const ids = close.slice(0, MEANING_TOP).map((c) => c.id);
    cache.set(bot.id, { key: msg.key, ids });
    return ids;
  } catch (err) {
    console.error("[meaning recall]", (err as Error)?.message ?? err);
    cache.delete(bot.id);
    return [];
  }
}

setMeaningRecall((bot, key) => { const c = cache.get(bot.id); return c && c.key === key ? c.ids : []; });
