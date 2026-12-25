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

/** What this server can really offer, sent with its public plans (publicoffer.ts): the pages never announce more. */
export interface OfferFacts {
  /** Monthly plans can be paid online (billing/paddle.ts subscriptionsOn). */
  payable: boolean;
  /** Where to write to the operator (https:// or mailto:), or "". */
  contactUrl: string;
  /** The most a trial gives of a plan's AI budget. */
  trialBudgetEur: number;
  /** The server's own key serves the free models (freemodels.ts). */
  freeModels: boolean;
  /** The server has an image or a video service of its own. */
  media: boolean;
}

/** A paid plan opens to sign-up only when it can be paid; until then it is shown with a contact or « coming soon ». */
export const planOpen = (plan: Pick<HostedPlan, "kind" | "priceEur">, payable: boolean) => plan.kind === "free" || plan.priceEur <= 0 || payable;

/** What a trial gives of this plan's AI budget (hosted.ts planBaseEur), or null when it is the whole of it. */
export const trialPart = (plan: Pick<HostedPlan, "kind" | "aiBudgetEur">, trialDays: number, trialBudgetEur: number) =>
  plan.kind === "included" && trialDays > 0 && trialBudgetEur < plan.aiBudgetEur ? trialBudgetEur : null;
