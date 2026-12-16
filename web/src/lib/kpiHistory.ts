/**
 * The indicator history behind the small curves and « +1 » trends of the Pixel Close pages (server/src/kpihistory.ts).
 * A page passes the numbers it shows; they are recorded for the viewer's local day (once per change), and the last
 * seven days come back. A day the page was not opened stays empty: the curve shows only what was really seen.
 */
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { localDay, sparkPoints } from "./kpiTrend";
export { kpiTrend, localDay, sparkPoints } from "./kpiTrend";

export type KpiPage = "home" | "apps" | "missions" | "agents" | "creations" | "decisions" | "social" | "workflows" | "agenda";
export type KpiSeries = Record<string, (number | null)[]>;


/** Records `values` (only the known numbers) and returns the 7-day series, today's value included. */
export function useKpiHistory(page: KpiPage, values: Record<string, number | null | undefined>): KpiSeries {
  const known = Object.fromEntries(Object.entries(values).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])));
  const sig = JSON.stringify(known);
  const [series, setSeries] = useState<KpiSeries>({});
  useEffect(() => {
    if (sig === "{}") return;
    const day = localDay();
    let gone = false;
    const timer = window.setTimeout(() => {
      api("POST", "/kpi-history", { page, day, values: JSON.parse(sig) })
        .then(() => api<{ series: KpiSeries }>("GET", `/kpi-history?page=${page}&days=7&day=${day}&tz=${new Date().getTimezoneOffset()}`))
        .then((r) => { if (!gone) setSeries(r.series ?? {}); })
        .catch(() => { /* the curves are a bonus: the indicators stay as they are */ });
    }, 400);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [page, sig]);
  return series;
}

export function useSpark(points: (number | null)[] | undefined) {
  return useMemo(() => sparkPoints(points), [points]);
}
