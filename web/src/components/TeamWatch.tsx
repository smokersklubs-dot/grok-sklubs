import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { relTime } from "../lib/format";
import { useStore } from "../store";
import type { Workspace } from "../types";
import { Icon } from "./Icon";
import { ErrorNote, Loading, Toggle } from "./ui";
import type { TeamAlert, TeamAlertAction, TeamWatchSettings, TeamWatchView } from "../../../server/src/clientshared/teamwatch";
import "./TeamWatch.css";

/* =====================================================================================
 * Spec 09, V1-030 — « Alertes de projet » in a workspace's panel (server: teamwatch.ts). The person alerted answers
 * « C'est noté », « Plus tard » or « Pas pour moi »; the managers set the daily limit or turn it off; the owner of the
 * bots sees, in short, who was told what.
 * ===================================================================================== */

const PER_DAY = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function TeamWatchPanel({ ws }: { ws: Workspace }) {
  const t = useT();
  const tick = useStore((s) => s.workspacesTick);
  const [view, setView] = useState<TeamWatchView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/workspaces/${enc(ws.id)}/watch`;
  const load = () => api<TeamWatchView>("GET", base).then(setView, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, [ws.id, tick]);

  const change = async (patch: Partial<TeamWatchSettings>) => {
    setError(null);
    try { const settings = await api<TeamWatchSettings>("PUT", base, patch); setView((v) => (v ? { ...v, settings } : v)); } catch (e) { setError(errText(e)); }
  };
  const act = async (a: TeamAlert, action: TeamAlertAction) => {
    setError(null); setBusy(a.id);
    try { await api("POST", `${base}/alerts/${enc(a.id)}`, { action }); await load(); } catch (e) { setError(errText(e)); } finally { setBusy(null); }
  };

  if (!view) return <section className="brief-card brief-sub" aria-label={t("teamwatch.title")}>{error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</section>;
  const { settings } = view;
  const open = view.mine.filter((a) => a.status === "sent");
  const handled = view.mine.filter((a) => a.status !== "sent").slice(0, 5);
  return (
    <section className="brief-card brief-sub" aria-label={t("teamwatch.title")}>
      <header className="brief-head">
        <span className="brief-icon is-alert" aria-hidden="true"><Icon name="bell" size={18} /></span>
        <div className="brief-head-text">
          <h4 className="brief-title">{t("teamwatch.title")} {open.length > 0 && <span className="chip brief-count-chip">{open.length}</span>}</h4>
          <p className="muted small">{settings.enabled ? t("teamwatch.on", { n: settings.perDay }) : t("teamwatch.off")}</p>
        </div>
        {view.canEdit && <Toggle checked={settings.enabled} onChange={(v) => void change({ enabled: v })} label={t("teamwatch.toggle")} />}
      </header>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {view.canEdit && settings.enabled && (
        <label className="brief-delay small">
          <span>{t("teamwatch.limit")}</span>
          <select className="input input-small" value={settings.perDay} onChange={(e) => void change({ perDay: Number(e.target.value) })}>
            {PER_DAY.map((d) => <option key={d} value={d}>{t("teamwatch.perDay", { n: d })}</option>)}
          </select>
        </label>
      )}

      {open.length === 0 && handled.length === 0 ? <p className="muted small brief-q-empty">{t("teamwatch.empty")}</p> : (
        <ul className="brief-questions">
          {open.map((a) => (
            <li key={a.id} className="brief-question watch-alert">
              <p className="small muted">{t("teamwatch.from", { bot: a.botName, when: relTime(a.sentAt) })}</p>
              <p className="brief-q-text">{a.title}</p>
              {a.body && <p className="small watch-body">{a.body}</p>}
              <p className="watch-next small"><Icon name="target" size={13} /> <span><strong>{t("teamwatch.next")}</strong> {a.nextAction}</span></p>
              <div className="brief-options watch-actions">
                <button type="button" className="btn btn-small btn-primary" disabled={busy === a.id} onClick={() => void act(a, "seen")}><Icon name="check" size={14} /> {t("teamwatch.seen")}</button>
                <button type="button" className="btn btn-small" disabled={busy === a.id} onClick={() => void act(a, "later")}><Icon name="clock" size={14} /> {t("teamwatch.later")}</button>
                {!a.forOwner && <button type="button" className="btn btn-small btn-ghost" disabled={busy === a.id} onClick={() => void act(a, "not_mine")}>{t("teamwatch.notMine")}</button>}
              </div>
            </li>
          ))}
          {handled.map((a) => (
            <li key={a.id} className="brief-question is-done">
              <p className="small muted">{t("teamwatch.from", { bot: a.botName, when: relTime(a.sentAt) })}</p>
              <p className="brief-q-text">{a.title}</p>
              <p className="small brief-inline-ok"><Icon name={a.status === "later" ? "clock" : "check"} size={13} /> {t(`teamwatch.status.${a.status}` as "teamwatch.status.seen")}</p>
            </li>
          ))}
        </ul>
      )}

      {view.sent.length > 0 && (
        <details className="brief-versions watch-sent">
          <summary className="small">{t("teamwatch.sentTitle", { n: view.sent.length })}</summary>
          <ul className="list">
            {view.sent.map((s) => (
              <li key={s.id} className="list-row small">
                <div className="list-row-text">
                  <span className="list-row-title">{s.title}</span>
                  <span className="list-row-sub">{t(s.toOwner ? "teamwatch.sentToYou" : "teamwatch.sentTo", { bot: s.botName, name: s.toName, when: relTime(s.sentAt) })}{s.trimmed ? ` · ${t("teamwatch.trimmed")}` : ""}</span>
                </div>
                <span className={`chip watch-status status-${s.status}`}>{t(`teamwatch.status.${s.status}` as "teamwatch.status.seen")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
