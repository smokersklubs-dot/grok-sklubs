import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { compactNumber, money, workDuration } from "../lib/format";
import { sparkPath, trendOf, type Avg, type PerTaskReport } from "../lib/pertask";
import "./UsagePerTask.css";

/**
 * V1-058 « Ressources par tâche terminée » (Settings → Usage, under the 30-day chart): the average time, cost and tokens
 * of one finished task — routine runs, background tasks, work-board tasks — over the last 7 days, its change against
 * the 7 before, and a 14-day curve. Only what the server really recorded for each kind (server usagepertask.ts): each
 * tile says what it rests on, and too few tasks give « pas encore assez de données », never a made-up number.
 */
type Measure = "time" | "cost" | "tokens";
const DAY_FIELD = { time: "ms", cost: "usd", tokens: "tokens" } as const;

export function UsagePerTask({ initial }: { initial?: PerTaskReport }) {
  const t = useT();
  const [data, setData] = useState<PerTaskReport | null>(initial ?? null), [error, setError] = useState("");
  useEffect(() => {
    if (initial) return;
    let dead = false;
    api<PerTaskReport>("GET", "/usage/per-task").then((d) => !dead && setData(d), (e) => !dead && setError(errText(e)));
    return () => { dead = true; };
  }, [initial]);
  if (error) return <p className="muted small" role="alert">{error}</p>;
  if (!data) return null;
  const { current: cur, minTasks: min } = data;
  const show = (m: Measure, v: number) => (m === "time" ? workDuration(v) : m === "cost" ? money(v) : compactNumber(Math.round(v)));
  const kinds = (["routine", "background", "board"] as const).filter((k) => cur.kinds[k] > 0).map((k) => t(`pertask.kind.${k}` as Key, { n: cur.kinds[k] })).join(" · ");
  return (
    <section className="pertask" aria-labelledby="pertask-title">
      <div className="pertask-head">
        <h3 id="pertask-title" className="pertask-title">{t("pertask.title")}</h3>
        <span className="muted small">{t("pertask.window", { days: data.windowDays, n: cur.tasks })}{kinds ? ` (${kinds})` : ""}</span>
      </div>
      {cur.tasks < min ? <p className="muted small pertask-few">{t("pertask.few", { min, days: data.windowDays })}</p> : (
      <div className="pertask-tiles">
        {(["time", "cost", "tokens"] as const).map((m) => (
          <Tile key={m} m={m} avg={cur[m]} before={data.previous[m]} change={data.trend[m]} min={min} show={show}
            points={data.days.map((d) => d[DAY_FIELD[m]])} />
        ))}
      </div>)}
    </section>
  );
}

function Tile({ m, avg, before, change, min, show, points }: { m: Measure; avg: Avg; before: Avg; change: number | null; min: number; show: (m: Measure, v: number) => string; points: (number | null)[] }) {
  const t = useT();
  const trend = trendOf(change);
  const path = sparkPath(points, 120, 28);
  const label = t(`pertask.${m}` as Key);
  return (
    <div className="pertask-tile">
      <p className="pertask-label">{label}</p>
      {avg.value === null
        ? <p className="pertask-empty">{t("pertask.notEnough")}</p>
        : <p className="pertask-value">{show(m, avg.value)}</p>}
      <p className="muted small">{t("pertask.basis", { n: avg.n })} · {t(`pertask.what.${m}` as Key)}</p>
      {trend
        ? <p className={`pertask-trend is-${trend.dir}`}>{trend.dir === "flat" ? t("pertask.flat") : t(trend.dir === "up" ? "pertask.up" : "pertask.down", { percent: trend.percent })} <span className="muted">{t("pertask.vs", { before: show(m, before.value ?? 0) })}</span></p>
        : <p className="muted small">{avg.value === null ? "" : t("pertask.noTrend", { days: points.length / 2 })}</p>}
      {path && (
        <svg className="pertask-spark" viewBox="0 0 120 28" preserveAspectRatio="none" role="img" aria-label={t("pertask.spark", { what: label, days: points.length })}>
          <line x1="0" x2="120" y1="27" y2="27" className="pertask-spark-base" />
          <line x1="60" x2="60" y1="0" y2="28" className="pertask-spark-mid" />
          <path d={path} className="pertask-spark-line" />
        </svg>
      )}
    </div>
  );
}
