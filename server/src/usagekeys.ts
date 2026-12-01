import { q } from "./db.js";
import { listProviders, type TurnUsage } from "./llm/index.js";
import type { UsageByKeyRow, UsageKeysView } from "./modelgrouptypes.js";
import { switchesOf } from "./modelswitches.js";
import { isSubscriptionModel, setUsageKeyHook } from "./usage.js";

/**
 * « Clé utilisée » on the usage page (audit magpie, À faire n° 3, line 44): which key paid for each call — by its NAME
 * (« Travail », « Clé principale », the account's own OpenRouter, the server's free share), never its value. The key ring
 * (providerkeys.ts) and the free models (freemodels.ts) put the name on the call's usage (TurnUsage.key); a call on the
 * server's own .env keys reads "@server", a subscription "@subscription". Older lines have none ("").
 */
if (!q.all<{ name: string }>("PRAGMA table_info(usage)").some((c) => c.name === "key_name")) q.run("ALTER TABLE usage ADD COLUMN key_name TEXT NOT NULL DEFAULT ''");

const serverModel = (model: string) => listProviders().some((p) => p.id !== "demo" && p.available() && p.models.includes(model));
/** The name written for one call. */
export function keyNameOf(model: string, u: TurnUsage): string {
  if (u.key) return u.key.slice(0, 60);
  if (isSubscriptionModel(model)) return "@subscription";
  return serverModel(model) ? "@server" : "";
}
setUsageKeyHook((model, u) => q.run("UPDATE usage SET key_name = ? WHERE rowid = last_insert_rowid()", keyNameOf(model, u)));

const monthStart = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };

/** This month's calls of the account by model and key, and its model switches. */
export function usageKeys(userId: string, since = monthStart()): UsageKeysView {
  const rows: UsageByKeyRow[] = q.all<{ model: string; key_name: string; n: number; i: number; o: number; c: number }>(
    `SELECT model, key_name, COUNT(*) AS n, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(cost_usd) AS c FROM usage
     WHERE user_id = ? AND at >= ? GROUP BY model, key_name ORDER BY c DESC, n DESC LIMIT 100`, userId, since)
    .map((r) => ({ model: r.model, key: r.key_name, turns: r.n, inputTokens: r.i, outputTokens: r.o, costUsd: r.c }));
  return { rows, switches: switchesOf(userId, since) };
}
