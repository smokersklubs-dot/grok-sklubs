import { subscriptionsOn } from "./billing/paddle.js";
import type { OfferFacts } from "./clientshared/publicPlans.js";
import { sharedModelsOn } from "./freemodels.js";
import { hostedSettings } from "./hosted.js";
import { imageServiceFor } from "./mediakeys.js";
import { videoService } from "./video.js";

/** What this server can really offer: the public pages, GET /plans and GET /public/landing announce this, never more. */
export function offerFacts(): OfferFacts {
  const s = hostedSettings.get();
  return { payable: subscriptionsOn(), contactUrl: s.contactUrl, trialBudgetEur: s.trialBudgetEur, freeModels: sharedModelsOn(), media: !!imageServiceFor(undefined) || !!videoService() };
}
