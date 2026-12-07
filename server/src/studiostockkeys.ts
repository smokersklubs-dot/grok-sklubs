import { seal, unseal } from "./auth.js";
import { q } from "./db.js";
import { operatorKeysAllowed } from "./hosted.js";
import { audit, now } from "./store.js";
import { stockProviders, type StockProvider } from "./studiocutaways.js";

/**
 * F9: the account's own keys for the stock libraries (Pexels, Pixabay), entered in the studio by the owner. Same rules
 * as the account's media keys (mediakeys.ts): sealed (auth.ts seal; the data-key rotation finds `key_enc` by itself),
 * never sent back to the browser (only « a key is saved »), never shown to a bot, never written in a log or the
 * activity journal (which names the library only), and used for this account only. The administrator may also set
 * PEXELS_API_KEY / PIXABAY_API_KEY for the server; they serve an account only when its plan may use the server's keys
 * (hosted.ts operatorKeysAllowed). No key ships with Sklubot.
 */
q.run(`CREATE TABLE IF NOT EXISTS stock_keys (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, key_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, provider))`);

export const isStockProvider = (v: unknown): v is StockProvider => typeof v === "string" && (stockProviders as readonly string[]).includes(v);
const LABEL: Record<StockProvider, string> = { pexels: "Pexels", pixabay: "Pixabay" };
const ENV: Record<StockProvider, string> = { pexels: "PEXELS_API_KEY", pixabay: "PIXABAY_API_KEY" };

export class StockKeyError extends Error { constructor(message: string) { super(message); } }

export interface StockKeyView { provider: StockProvider; own: boolean; server: boolean; updatedAt: number }

export const stockKeys = {
  /** What the owner sees for each library: whether their own key is saved, whether the server offers one. */
  list(userId: string): StockKeyView[] {
    const rows = q.all<{ provider: string; updated_at: number }>("SELECT provider, updated_at FROM stock_keys WHERE user_id = ?", userId);
    return stockProviders.map(provider => {
      const row = rows.find(r => r.provider === provider);
      return { provider, own: !!row, server: !!process.env[ENV[provider]] && operatorKeysAllowed(userId), updatedAt: row?.updated_at ?? 0 };
    });
  },
  set(userId: string, provider: StockProvider, raw: unknown) {
    const key = typeof raw === "string" ? raw.trim() : "";
    if (!key || key.length > 200 || /\s/.test(key)) throw new StockKeyError("Colle la clé, sans espace.");
    const t = now();
    const prev = q.get<{ created_at: number }>("SELECT created_at FROM stock_keys WHERE user_id = ? AND provider = ?", userId, provider);
    q.run(`INSERT INTO stock_keys (user_id, provider, key_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, provider) DO UPDATE SET key_enc = excluded.key_enc, updated_at = excluded.updated_at`, userId, provider, seal(key), prev?.created_at ?? t, t);
    audit(userId, "apps", `${prev ? "Updated" : "Added"} own stock library key: ${LABEL[provider]}`);
  },
  remove(userId: string, provider: StockProvider): boolean {
    const done = Number(q.run("DELETE FROM stock_keys WHERE user_id = ? AND provider = ?", userId, provider).changes) > 0;
    if (done) audit(userId, "apps", `Removed own stock library key: ${LABEL[provider]}`);
    return done;
  },
  /** The key to call the library with for this account (its own first), for the server's own calls only. */
  secret(userId: string, provider: StockProvider): string | null {
    const row = q.get<{ key_enc: string }>("SELECT key_enc FROM stock_keys WHERE user_id = ? AND provider = ?", userId, provider);
    const own = row ? unseal(row.key_enc) : null;
    if (own) return own;
    const server = process.env[ENV[provider]];
    return server && operatorKeysAllowed(userId) ? server : null;
  },
};
