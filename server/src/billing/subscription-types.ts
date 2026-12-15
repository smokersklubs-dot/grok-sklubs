export interface SubscriptionPaymentsView {
  enabled: boolean;
  environment: "sandbox" | "production" | null;
  managed: boolean;
  cancelAt: number | null;
  pendingPlanId: string | null;
  canCancelCheckout: boolean;
  reconciliationRequired: boolean;
}

export interface SubscriptionCheckout {
  id: string; user_id: string; plan_id: string; amount_minor: number;
  environment: "sandbox" | "production"; product_id: string;
  transaction_id: string | null; checkout_url: string | null;
  state: "creating" | "open" | "uncertain" | "bound" | "closed";
  created_at: number; updated_at: number;
}
export interface PaddleSubscriptionRecord {
  id: string; user_id: string; checkout_id: string; customer_id: string;
  status: string; event_at: number; event_id: string; period_end: number | null; cancel_at: number | null;
}
