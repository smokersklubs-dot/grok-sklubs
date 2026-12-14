/** Legacy provider contract for manual billing. Native Paddle subscriptions are implemented in
 * subscriptions.ts and subscription-events.ts, through the SAME signed webhook and entitlement store
 * as prepaid credits. PADDLE_SUBSCRIPTIONS=1 explicitly enables monthly checkout; existing manual
 * plans keep their behavior. The registry remains compatible with unconfigured webhook routes.
 * See docs/MODE-HEBERGE.md for configuration, cancellation and qualification limits.
 */
import type { SubscriptionStatus } from "../shared.js";

/** What a provider event changes on one account. */
export interface BillingChange { userId: string; status?: SubscriptionStatus; periodEnd?: number | null; externalRef?: string; planId?: string }

export interface PaymentProvider {
  readonly id: string;
  readonly label: string;
  /** Manual providers have no webhook: the operator records payments by hand. */
  readonly manual: boolean;
  /** Checks the signature and returns the events (id + raw payload). Throws on a bad signature. */
  verifyWebhook?(rawBody: string, headers: Record<string, string>): Promise<{ id: string; payload: unknown }[]>;
  /** Maps verified events to account changes. */
  handleWebhook?(events: { id: string; payload: unknown }[]): Promise<BillingChange[]>;
  /** The provider's own payment page for this account and plan, when it has one. */
  checkoutUrl?(userId: string, planId: string): Promise<string | null>;
}

/** Manual plans: the operator records payments (Settings → Administration). */
export const manualProvider: PaymentProvider = { id: "manual", label: "Manuel / Manual", manual: true };

/** Compatibility registry. Paddle uses the native route before this fallback is consulted. */
export const PROVIDERS: Record<string, PaymentProvider> = { manual: manualProvider };

/**
 * Names whose webhook route answers 501 instead of 404, to say "not connected here": `paddle` (until configured) and
 * `stripe`, an address earlier versions documented (Stripe is no longer used; an old webhook pointed at it changes nothing).
 */
export const PLANNED_PROVIDERS = ["paddle", "stripe"] as const;
