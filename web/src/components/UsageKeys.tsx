import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { compactNumber, dateTime, money } from "../lib/format";
import { useStore } from "../store";
import type { UsageKeysView } from "../types";
import { keyNameLabel } from "./KeyQuota";
import { ErrorNote, Loading } from "./ui";

/**
 * Settings → Usage: this month's calls by model and by the key that paid (« Clé utilisée »), and the model switches —
 * « Réponse de X (Y avait atteint sa limite) » (server/src/usagekeys.ts, modelswitches.ts).
 */
export function UsageKeysBlock() {
  const t = useT();
  const headingId = useId();
  const tick = useStore((s) => s.usageTick);
  const [view, setView] = useState<UsageKeysView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<UsageKeysView>("GET", "/usage/keys", undefined, controller.signal).then((v) => {
      if (!controller.signal.aborted) { setView(v); setError(null); }
    }, (e: unknown) => { if (!controller.signal.aborted) setError(errText(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tick, retry]);
  if (view && view.rows.length === 0 && view.switches.length === 0 && !error) return null;
  return (
    <>
      {(!view || error) && (
        <>
          {!view && <h3 className="pane-heading">{t("usageKeys.heading")}</h3>}
          <ErrorNote>{error}</ErrorNote>
          {error && <button type="button" className="btn btn-small" disabled={loading} onClick={() => setRetry(n => n + 1)}>{t("common.tryAgain")}</button>}
          {!view && loading && <Loading />}
        </>
      )}
      {view && view.rows.length > 0 && (
        <>
          <h3 id={headingId} className="pane-heading">{t("usageKeys.heading")}</h3>
          <div className="table-wrap" role="region" aria-labelledby={headingId} tabIndex={0}>
            <table className="table usage-keys-table">
              <thead>
                <tr><th scope="col">{t("usageKeys.colModel")}</th><th scope="col">{t("usageKeys.colKey")}</th><th scope="col" className="num">{t("usage.turns")}</th><th scope="col" className="num">{t("usage.colCost")}</th></tr>
              </thead>
              <tbody>
                {view.rows.map((r) => (
                  <tr key={`${r.model}|${r.key}`}>
                    <th scope="row" className="usage-keys-model">{r.model}</th>
                    <td>{keyNameLabel(t, r.key)}</td>
                    <td className="num">{compactNumber(r.turns)}</td>
                    <td className="num">{money(r.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {view && view.switches.length > 0 && (
        <>
          <h3 className="pane-heading">{t("usageKeys.switches")}</h3>
          <ul className="list usage-switches">
            {view.switches.map((s, i) => (
              <li key={`${s.at}|${i}`} className="list-row">
                <span className="list-row-text">
                  <span className="list-row-title">{t(`usageKeys.switch.${s.reason}` as Key, { to: s.to, from: s.from })}</span>
                  <span className="list-row-sub">{s.botName} · {dateTime(s.at)}{s.group ? ` · ${t("usageKeys.inGroup", { group: s.group })}` : ""}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
