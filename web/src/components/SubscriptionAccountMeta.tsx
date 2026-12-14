import { useEffect, useState } from "react";
import { api, enc } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { SubscriptionAccountUsage } from "../types";
import { dateTime } from "../lib/format";

/** Last attributed observation, not a claim that this account is currently connected. */
export function SubscriptionAccountMeta({ botId, model }: { botId: string; model: string }) {
  const t = useT();
  const locale = useStore(s => s.locale), tick = useStore(s => s.usageTick);
  const engine = model.split(":")[0];
  const eligible = engine === "claude-code" || engine === "codex";
  const request = botId + ":" + engine;
  const [result,setResult] = useState<{request:string;usage:SubscriptionAccountUsage|null}|null>(null);
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    api<{usage:SubscriptionAccountUsage|null}>("GET",`/connect-subscription/last-usage?bot=${enc(botId)}&engine=${enc(engine)}`)
      .then(r => { if (active) setResult({request,usage:r.usage}); }, () => { if (active) setResult({request,usage:null}); });
    return () => { active = false; };
  },[botId,engine,eligible,request,tick]);
  if (!eligible) return null;
  const u = result?.request === request ? result.usage : null;
  const historical = locale === "fr" ? "Dernier relevé attribué" : "Last attributed observation";
  const unknown = locale === "fr" ? "Compte ou quota non confirmé" : "Account or quota not confirmed";
  const pct = (v:number|null) => v === null ? t("usage.notReported") : Math.round(v*100) + "%";
  return <span className="muted small" title={u ? dateTime(u.at) : unknown}>
    {u ? <>{historical} · {u.plan ? u.plan + " · " : ""}#{u.accountId.slice(0,8)} · {t("usage.fiveHour")} {pct(u.fiveHour)} · {t("usage.sevenDay")} {pct(u.sevenDay)} · {dateTime(u.at)}</> : unknown}
  </span>;
}
