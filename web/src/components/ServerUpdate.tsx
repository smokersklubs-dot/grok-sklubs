/**
 * Platform item 8 — Settings → Compte (server owner only): « Mise à jour du serveur ». Shows the version running on the
 * server and the main branch, the last attempt of deploy/auto-update.sh, and « Mettre à jour maintenant » when that
 * script is set up on the server (it applies only signed versions, after a backup, with automatic rollback). Otherwise:
 * how to set it up, or to update by hand. Server: server/src/serverupdate.ts (403 for anyone but the owner: nothing shows).
 */
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote } from "./ui";
import "./Passkeys.css";

interface UpdateView { hosted: boolean; configured: boolean; auto: boolean; deployed: string | null; deployedTag: string | null; main: string | null; behind: boolean; last: { at: string | null; result: string; message: string; version: string | null } | null; requested: boolean; canRequest: boolean; howTo: string }

export function ServerUpdateSettings() {
  const t = useT();
  const [v, setV] = useState<UpdateView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (useStore.getState().serverOwner === false) return; void api<UpdateView>("GET", "/server/update").then((r) => setV(r && typeof r.configured === "boolean" ? r : null), () => setV(null)); }, []);
  if (!v) return null;
  const ask = async (body: unknown) => { setError(null); try { setV(await api<UpdateView>("POST", "/server/update", body)); } catch (e) { setError(errText(e)); } };
  return (
    <section className="security-block server-update" aria-labelledby="srv-update-title">
      <h3 className="pane-heading" id="srv-update-title"><Icon name="refresh" size={15} /> {t("srvUpdate.title")}</h3>
      <dl className="srv-update-facts">
        <dt>{t("srvUpdate.running")}</dt><dd className="mono">{v.deployedTag ? `${v.deployedTag} · ` : ""}{v.deployed ?? t("srvUpdate.unknown")}</dd>
        <dt>{t("srvUpdate.main")}</dt><dd className="mono">{v.main ?? t("srvUpdate.unknown")}{v.deployed && v.main && <span className={`chip ${v.behind ? "state-warn" : "state-working"}`}>{t(v.behind ? "srvUpdate.behind" : "srvUpdate.same")}</span>}</dd>
        {v.last && <><dt>{t("srvUpdate.last")}</dt><dd>{t(`srvUpdate.result.${v.last.result}` as Key)}{v.last.message ? ` — ${v.last.message}` : ""}</dd></>}
      </dl>
      {v.hosted ? <p className="muted small">{t("srvUpdate.hosted")}</p>
        : v.requested ? (
          <p className="small" role="status"><Icon name="clock" size={13} /> {t("srvUpdate.requested")} <button type="button" className="link" onClick={() => void ask({ cancel: true })}>{t("common.cancel")}</button></p>
        ) : v.canRequest ? (
          <div className="action-row">
            <p className="muted small">{t("srvUpdate.hint")}</p>
            <ConfirmButton className="btn btn-small btn-primary" label={t("srvUpdate.now")} confirmLabel={t("srvUpdate.nowConfirm")} onConfirm={() => ask({ confirm: true })} />
          </div>
        ) : (
          <div className="muted small">
            <p>{t(v.configured ? "srvUpdate.autoOff" : "srvUpdate.notSet")}</p>
            <pre className="mono srv-update-howto">sudo bash deploy/auto-update.sh install{"\n"}# .env : SKLUBOT_AUTO_UPDATE=1{"\n"}# {t("srvUpdate.byHand")} : bash deploy/update.sh</pre>
          </div>
        )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </section>
  );
}
