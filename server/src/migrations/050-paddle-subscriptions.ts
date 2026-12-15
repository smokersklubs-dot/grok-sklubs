import type { DatabaseSync } from "node:sqlite";

/** Additive. Paddle subscription bookkeeping for hosted accounts: one row per Paddle subscription and
 * per started checkout, keyed by the Paddle identifiers; deleting an account removes its rows.
 * Also the operator hold on subscriptions: an account whose operator_hold is 1 is kept out of new
 * paid cycles until the hold is reviewed (default 0 keeps existing rows untouched).
 */
export function paddleSubscriptionsSchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS paddle_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    paddle_subscription_id TEXT NOT NULL UNIQUE,
    paddle_customer_id TEXT,
    status TEXT NOT NULL,
    current_period_end INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS paddle_subscriptions_user ON paddle_subscriptions(user_id);
  CREATE TABLE IF NOT EXISTS paddle_subscription_checkouts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    paddle_checkout_id TEXT NOT NULL UNIQUE,
    subscription_id TEXT REFERENCES paddle_subscriptions(id) ON DELETE SET NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS paddle_subscription_checkouts_user ON paddle_subscription_checkouts(user_id);`);
  const cols = db.prepare("PRAGMA table_info(subscriptions)").all().map((r) => String((r as { name?: unknown }).name ?? ""));
  if (!cols.includes("operator_hold")) {
    db.exec("ALTER TABLE subscriptions ADD COLUMN operator_hold INTEGER NOT NULL DEFAULT 0 CHECK(operator_hold IN (0,1))");
  }
}
