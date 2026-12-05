import { ProviderError } from "./types.js";

/** Workers AI 3036 is the daily allowance. Other 429s, including capacity (3040), have a shorter cooldown. */
export function cloudflareFreeQuotaError(status: number, detail: string, now = Date.now()): ProviderError | null {
  if (status !== 429 || !/(?:"code"\s*:\s*"?3036\b|daily free allocation)/i.test(detail)) return null;
  return new ProviderError("Cloudflare Workers AI daily free quota exhausted", {
    status, transient: false, code: "out_of_credit", retryAfterMs: 86_400_000 - now % 86_400_000,
  });
}
