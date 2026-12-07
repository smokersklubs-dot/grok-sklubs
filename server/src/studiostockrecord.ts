import { q } from "./db.js";
import { validCredit, type StudioCredit } from "./studiocutaways.js";

/**
 * F9: the server's own record of each stock clip it downloaded for a bot (who made it, where it comes from, under
 * which licence, when). A project's credits are rebuilt from this record on every save (studiocutaways.ts
 * tidyCutaways), so a credit cannot be lost or changed by an edit: what was downloaded is what is credited.
 */
q.run(`CREATE TABLE IF NOT EXISTS stock_downloads (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, path TEXT NOT NULL, credit TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY (bot_id, path))`);

export function recordStockCredit(botId: string, credit: StudioCredit) {
  q.run(`INSERT INTO stock_downloads (bot_id, path, credit, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(bot_id, path) DO UPDATE SET credit = excluded.credit`, botId, credit.path, JSON.stringify(credit), credit.downloadedAt);
}

export function stockCreditOf(botId: string, path: string): StudioCredit | null {
  const row = q.get<{ credit: string }>("SELECT credit FROM stock_downloads WHERE bot_id = ? AND path = ?", botId, path);
  if (!row) return null;
  try { const c = JSON.parse(row.credit); return validCredit(c) ? c : null; } catch { return null; }
}
