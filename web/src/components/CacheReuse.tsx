import { useEffect, useState } from "react";
import { api } from "../api";
import { useT, intlTag } from "../i18n";
import { useStore } from "../store";
import "./UsageChart.css";

/**
 * OBT-056 — the share of the prompt the providers served again from their cache over the last 30 days (server:
 * usagecache.ts): the account's rate, then per model and per bot. Shown under the daily chart in Settings → Usage;
 * nothing is shown while there is no usage to speak of, or when the figures cannot be read.
 */
interface Share { inputTokens: number; cachedTokens: number; rate: number }
interface Data { days: number; total: Share; byModel: (Share & { model: string })[]; byBot: (Share & { botId: string; name: string })[] }

export function CacheReuse({ initial }: { initial?: Data }) {
  const t = useT();
  const locale = useStore((s) => s.locale);
  const [data, setData] = useState<Data | null>(initial ?? null);
  useEffect(() => {
    if (initial) return;
    let dead = false;
    api<Data>("GET", "/usage/cache").then((d) => { if (!dead && d?.total) setData(d); }, () => undefined);
    return () => { dead = true; };
  }, [initial]);
  if (!data || data.total.inputTokens <= 0) return null;
  const pct = (r: number) => `${Math.round(r * 100)} %`;
  const tokens = (n: number) => new Intl.NumberFormat(intlTag(locale), { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const row = (key: string, label: string, s: Share) => (
    <tr key={key}>
      <th scope="row" className="truncate">{label}</th>
      <td>{pct(s.rate)}</td>
      <td className="muted">{t("usage.cache.tokens", { cached: tokens(s.cachedTokens), input: tokens(s.inputTokens) })}</td>
    </tr>
  );
  return (
    <details className="usage-cache">
      <summary>{t("usage.cache.title", { rate: pct(data.total.rate), days: data.days })}</summary>
      <p className="field-hint">{t("usage.cache.hint")}</p>
      <div className="usage-cache-scroll">
        <table className="usage-cache-table">
          <thead><tr><th scope="col">{t("usage.cache.byModel")}</th><th scope="col">{t("usage.cache.rate")}</th><th scope="col">{t("usage.cache.volume")}</th></tr></thead>
          <tbody>{data.byModel.map((m) => row(`m:${m.model}`, m.model, m))}</tbody>
          <thead><tr><th scope="col">{t("usage.cache.byBot")}</th><th scope="col">{t("usage.cache.rate")}</th><th scope="col">{t("usage.cache.volume")}</th></tr></thead>
          <tbody>{data.byBot.map((b) => row(`b:${b.botId}`, b.name || t("usage.cache.deletedBot"), b))}</tbody>
        </table>
      </div>
    </details>
  );
}
