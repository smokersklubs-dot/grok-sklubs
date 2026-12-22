import { config } from "./config.js";
import { accessOf, freeComputerPlan, hostedMode } from "./hosted.js";
import { setFreeShare } from "./linux.js";

/**
 * Hosted mode: what the accounts on a plan of kind "free" may take of the server's computers, so that the paying ones
 * always find some. Nothing here concerns a paying account, an operator or a server that is not hosted.
 *   - FREE_PLAN_DESKTOPS     with a computer of their own (FREE_PLAN_COMPUTER=personal): how many of the MAX_DESKTOPS places
 *                            they may take together (default: half, at least 1). Past it a free account waits for another
 *                            free one to finish (linux.ts serverRoom). The shared pool has its own limit (freecomputers.ts).
 *   - FREE_PLAN_JOB_HOURS    how long one of their background jobs may run (default 1; never more than JOB_MAX_HOURS)
 *   - FREE_PLAN_HOURS_MONTH  their computer hours per month (default: none; computerhours.ts), apart from
 *                            COMPUTER_HOURS_MONTH, which counts for every customer
 */
const setting = (key: string, dflt: number, min: number) => {
  const raw = (process.env[key] ?? "").trim(), n = Number(raw);
  return raw && Number.isFinite(n) ? Math.max(min, n) : dflt;
};
export function onFreePlan(userId: string): boolean {
  if (!hostedMode()) return false;
  const a = accessOf(userId);
  return !a.operator && a.plan?.kind === "free";
}
export const freePlanDesktops = () => Math.floor(setting("FREE_PLAN_DESKTOPS", Math.max(1, Math.floor(config.maxDesktops / 2)), 1));
/** How long a background job of this account may run (jobs.ts). */
export const jobMaxMsOf = (userId: string) => (onFreePlan(userId) ? Math.min(config.jobMaxMs, setting("FREE_PLAN_JOB_HOURS", 1, 0.05) * 3_600_000) : config.jobMaxMs);
/** The free plan's own computer hours per month for this account, or null. */
export const freeHoursCap = (userId: string): number | null => (onFreePlan(userId) ? setting("FREE_PLAN_HOURS_MONTH", 0, 0) || null : null);

setFreeShare({ on: (userId) => onFreePlan(userId) && !freeComputerPlan(userId), max: freePlanDesktops });
