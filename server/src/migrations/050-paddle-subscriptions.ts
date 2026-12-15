import type { DatabaseSync } from "node:sqlite";

/** Additive billing metadata. Existing subscriptions remain the entitlement authority.
 * Roll back with the pre-migration backup: older servers intentionally refuse a newer schema.
 * Never reset an uncertain checkout automatically: a provider may have accepted it. */
export function paddleSubscriptions(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE subscriptions ADD COLUMN operator_hold INTEGER NOT NULL DEFAULT 0 CHECK(operator_hold IN (0,1));
    -- Older rows do not reliably distinguish an operator suspension from expiry.
    -- Preserve existing suspensions until an operator explicitly reviews and lifts them.
    UPDATE subscriptions SET operator_hold=1 WHERE status='suspended';
    CREATE TABLE paddle_subscription_checkouts (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
      environment TEXT NOT NULL, product_id TEXT NOT NULL,
      transaction_id TEXT UNIQUE, checkout_url TEXT,
      state TEXT NOT NULL CHECK(state IN ('creating','open','uncertain','bound','closed')),
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX paddle_subscription_checkout_pending ON paddle_subscription_checkouts(user_id)
      WHERE state IN ('creating','open','uncertain','bound');
    CREATE TABLE paddle_subscriptions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      checkout_id TEXT NOT NULL UNIQUE REFERENCES paddle_subscription_checkouts(id),
      customer_id TEXT NOT NULL, status TEXT NOT NULL,
      event_at INTEGER NOT NULL, event_id TEXT NOT NULL,
      period_end INTEGER, cancel_at INTEGER
    );
    CREATE INDEX paddle_subscriptions_user ON paddle_subscriptions(user_id);
    CREATE TRIGGER paddle_subscription_account_delete BEFORE DELETE ON users
      WHEN EXISTS (SELECT 1 FROM paddle_subscription_checkouts WHERE user_id=OLD.id AND state!='closed')
      BEGIN SELECT RAISE(ABORT,'Close or reconcile the online subscription before deleting the account'); END;
  `);
}
