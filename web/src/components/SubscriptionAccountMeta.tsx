import { useEffect, useState } from "react";
import { api, enc } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { ActiveSubscriptionAccount, SubscriptionAccountUsage } from "../types";
import { dateTime } from "../lib/format";
import "./Comfort7.css";

/** Last attributed observation, not a claim that this account is currently connected. */
export function SubscriptionAccountMeta({ botId, model }: { botId: string; model: string }) {
  const t = useT();
  const tick = useStore(s => s.usageTick);
  const engine = model.split(":")[0];
  const eligible = engine === "claude-code" || engine === "codex";
  const request = botId + ":" + engine;
  const [result,setResult] = useState<{request:string;usage:SubscriptionAccountUsage|null}|null>(null);
  const [check,setCheck] = useState<{request:string;tick:number;pending:boolean;account:ActiveSubscriptionAccount|null}|null>(null);
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    api<{usage:SubscriptionAccountUsage|null}>("GET",`/connect-subscription/last-usage?bot=${enc(botId)}&engine=${enc(engine)}`)
      .then(r => { if (active) setResult({request,usage:r.usage}); }, () => { if (active) setResult({request,usage:null}); });
    return () => { active = false; };
  },[botId,engine,eligible,request,tick]);
  if (!eligible) return null;
  const current = check?.request === request && check.tick === tick ? check : null;
  const verify = async () => {
    const started = { request, tick, pending:true, account:null };
    setCheck(started);
    try {
      const r = await api<{signedIn:boolean|null;activeAccount:ActiveSubscriptionAccount|null}>("GET",`/connect-subscription/status?bot=${enc(botId)}&engine=${enc(engine)}&passive=1`);
      setCheck(prev => prev === started ? {...started,pending:false,account:r.signedIn ? r.activeAccount ?? null : null} : prev);
    } catch { setCheck(prev => prev === started ? {...started,pending:false} : prev); }
  };
  const accountCheck = <span className="subscription-meta muted small">
    <button className="btn btn-small" type="button" disabled={current?.pending} onClick={() => void verify()}>{t("usage.subCheckAccount")}</button>
    {current && !current.pending && <span role="status">{current.account ? t("usage.subCheckedAccount",{account:current.account.accountId.slice(0,8),when:dateTime(current.account.checkedAt)}) : t("usage.subUnconfirmed")}</span>}
  </span>;
  const u = result?.request === request ? result.usage : null;
  const historical = t("usage.subAttributed");
  const unknown = t("usage.subUnconfirmed");
  const meter = (label:string, value:number|null) => {
    const percent = value === null ? null : Math.round(value*100);
    return <span className="composer-gauge" data-level={percent === null ? "unknown" : percent >= 90 ? "high" : percent >= 70 ? "mid" : "low"}>
      {label} {percent !== null && <span className="gauge-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,percent)} aria-valuetext={percent+" %"}><span style={{width:Math.min(100,percent)+"%"}} /></span>}
      {percent === null ? t("usage.notReported") : percent+" %"}
    </span>;
  };
  if (!u) return <div className="subscription-meta muted small"><span>{unknown}</span>{accountCheck}</div>;
  return <div className="subscription-meta muted small">
    <span>{historical} · {u.plan ? u.plan + " · " : ""}#{u.accountId.slice(0,8)}</span>
    {meter(t("usage.fiveHour"),u.fiveHour)}
    {meter(t("usage.sevenDay"),u.sevenDay)}
    <span>{t("usage.subAt",{when:dateTime(u.at)})}{u.resetsAt !== null ? " · "+t("usage.resets",{when:dateTime(u.resetsAt)}) : ""}</span>
    {accountCheck}
  </div>;
}

