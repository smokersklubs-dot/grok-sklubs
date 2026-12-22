import { planOpen } from "../../../server/src/clientshared/publicPlans.ts";

/** Read the offer before any sign-up method can run. The server validates availability and invitations. */
export function signupOffer(search: string) {
  const params = new URLSearchParams(search);
  const planInvite = params.get("plan_invite") || undefined;
  const wanted = params.get("plan") ?? "";
  const plan = !planInvite && /^[a-z0-9][a-z0-9-]{1,39}$/.test(wanted) ? wanted : undefined;
  return { planInvite, plan, acceptTerms: false };
}

/** The plan a link named, as the server offers it now; `closed`: it cannot be paid yet, so no account may start on it. */
export function linkedPlan<P extends { id: string; kind: "free" | "included" | "byok"; priceEur: number }>(plans: P[], id: string | undefined, payable: boolean): { plan: P; closed: boolean } | null {
  const plan = plans.find((p) => p.id === id);
  return plan ? { plan, closed: !planOpen(plan, payable) } : null;
}
