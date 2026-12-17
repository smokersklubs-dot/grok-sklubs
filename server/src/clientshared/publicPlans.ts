import type { HostedPlan } from "../shared.js";

export type FreeComputerMode = "pool" | "none" | "personal";

/** A zero-price paid-tier trial is not the free sign-up option. */
export function isFreeOffer(plan: Pick<HostedPlan, "kind" | "priceEur">) {
  return plan.kind === "free" && plan.priceEur === 0;
}

/** Public pricing, both the app and HTML pages. A pool slot isn't a personal computer. */
export function planComputer(plan: Pick<HostedPlan, "kind" | "maxAwakeComputers">, mode: FreeComputerMode) {
  if (plan.maxAwakeComputers === 0) return "none";
  if (plan.kind === "free" && mode !== "personal") return mode;
  return plan.maxAwakeComputers ?? 1;
}
