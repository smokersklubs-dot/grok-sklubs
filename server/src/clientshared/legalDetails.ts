import type { HostedLegal } from "../shared.js";

/** The details a commercial site must publish about itself: without them the legal pages are incomplete (docs/MODE-HEBERGE.md). */
const REQUIRED: (keyof HostedLegal)[] = ["company", "address", "siret", "director", "email", "phone", "host"];

/**
 * What the operator still has to fill in (Settings → Administration → Legal details). `sells`: something is for sale, so
 * the consumer mediator is needed too. The legal form, the capital and the VAT number are left out: not everyone has them.
 */
export const missingLegal = (legal: HostedLegal, sells: boolean): (keyof HostedLegal)[] =>
  [...REQUIRED, ...(sells ? ["mediator" as const] : [])].filter((k) => !legal[k]?.trim());

/** Something is for sale: a paid plan shown to the public, or credits. */
export const sellsSomething = (plans: { public: boolean; archived: boolean; priceEur: number }[], creditsForSale: boolean) =>
  creditsForSale || plans.some((p) => p.public && !p.archived && p.priceEur > 0);
