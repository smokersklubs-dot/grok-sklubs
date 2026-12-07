import { useEffect, useId, useState } from "react";
import { api } from "../api";
import { useT, type Key } from "../i18n";
import { compactNumber, dateTime, money } from "../lib/format";
import { useStore } from "../store";
import type { UsageKeysView } from "../types";
import { keyNameLabel } from "./KeyQuota";

/**
 * Settings → Usage: this month's calls by model and by the key that paid (« Clé utilisée »), and the model switches —
 * « Réponse de X (Y avait atteint sa limite) » (server/src/usagekeys.ts, modelswitches.ts).
 */
export function UsageKeysBlock() {
  const t = useT();
  const headingId = useId();
  const tick = useStore((s) => s.usageTick);
  const [view, setView] = useState<UsageKeysView | null>(null);
  useEffect(() => {
    let dead = false;
    api<UsageKeysView>("GET", "/usage/keys").then((v) => !dead && setView(v), () => undefined);
    return () => { dead = true; };
  }, [tick]);
  if (!view || (view.rows.length === 0 && view.switches.length === 0)) return null;
  return (
    <>
      {view.rows.length > 0 && (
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
      {view.switches.length > 0 && (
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
