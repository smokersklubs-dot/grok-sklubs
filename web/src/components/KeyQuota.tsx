import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { compactNumber, money, relTime } from "../lib/format";
import type { KeyQuotaView, QuotaGauge } from "../types";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";
import "./ModelGroups.css";

/**
 * Settings → Models: what is left on each key of the account (server/src/keyquota.ts) — credit, free requests of the day,
 * the server's free share. Read from the providers' own free checks. « Inconnu » is never drawn as an empty bar.
 */
export const keyNameLabel = (t: ReturnType<typeof useT>, name: string): string =>
  name === "@server" ? t("usageKeys.key.server") : name === "@server-free" ? t("usageKeys.key.serverFree") : name === "@own-openrouter" ? t("usageKeys.key.ownOpenRouter")
    : name === "@subscription" ? t("usageKeys.key.subscription") : name || t("usageKeys.key.none");

function Gauge({ g }: { g: QuotaGauge }) {
  const t = useT();
  const label = t(`quota.kind.${g.kind}` as Key);
  const amount = (n: number) => (g.kind === "credit_usd" ? money(n) : compactNumber(n));
  const percent = g.left !== null && g.total !== null && g.total > 0 ? Math.max(0, Math.min(100, Math.round((g.left / g.total) * 100))) : null;
  const value = g.left === null ? (g.kind === "credit_usd" && g.total === null ? t("quota.unlimitedOrUnknown") : t("quota.unknown"))
    : g.total === null ? amount(g.left) : t("quota.of", { left: amount(g.left), total: amount(g.total) });
  return (
    <div className="meter-box quota-gauge">
      <div className="meter-head"><span>{label}</span><span className={g.left === null ? "muted small" : ""}>{value}</span></div>
      {percent !== null
        ? <div className={`meter ${percent <= 10 ? "is-over" : percent <= 25 ? "is-warn" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}><span style={{ width: `${percent}%` }} /></div>
        : <div className="meter is-unknown" aria-hidden="true" title={t("quota.unknownHint")} />}
    </div>
  );
}

export function KeyQuotaPanel() {
  const t = useT();
  const [keys, setKeys] = useState<KeyQuotaView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = (fresh = false) => {
    setBusy(true);
    api<{ keys: KeyQuotaView[] }>("GET", `/model-quota${fresh ? "?fresh=1" : ""}`).then((r) => { setKeys(r.keys); setError(null); }, (e) => setError(errText(e))).finally(() => setBusy(false));
  };
  useEffect(() => load(), []);
  if (!keys?.length) return error ? <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote> : null;
  return (
    <section className="key-quota" aria-labelledby="key-quota-heading">
      <div className="key-quota-head">
        <h3 className="pane-heading" id="key-quota-heading">{t("quota.heading")}</h3>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => load(true)}><Icon name="refresh" size={14} /> {t("quota.refresh")}</button>
      </div>
      <p className="muted small">{t("quota.hint")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      <ul className="list key-quota-list">
        {keys.map((k) => (
          <li key={`${k.providerId}|${k.keyId}`} className="list-row is-card key-quota-row">
            <Icon name="key" size={16} />
            <span className="list-row-text">
              <span className="list-row-title">{k.providerName} · {keyNameLabel(t, k.keyName)}</span>
              {k.status === "refused" && <span className="list-row-sub is-danger">{t("quota.refused")}</span>}
              {k.status !== "refused" && k.gauges.length === 0 && <span className="list-row-sub">{t("quota.noGauge")}</span>}
              {k.gauges.map((g) => <Gauge key={g.kind} g={g} />)}
              <span className="list-row-sub muted small">{t("quota.checked", { when: relTime(k.checkedAt) })}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
