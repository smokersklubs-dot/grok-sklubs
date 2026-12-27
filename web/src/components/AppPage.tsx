import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { APP_EVENTS, appIcon, appName, logKey, parseApp } from "../lib/appsKnowledge";
import { relTime } from "../lib/format";
import { useServerData } from "../lib/useServerData";
import { openAgent, openApp } from "../lib/workRoute";
import type { AppEntry } from "../../../server/src/apptypes";
import { capabilityReason, CapabilityStateChip, StatusChip } from "./Capability";
import { Icon, type IconName } from "./Icon";
import { ConfirmButton, Empty, ErrorNote, IconButton, Loading } from "./ui";

/**
 * Lot D — one connected app's page (`?view=apps&app=<id>`): its availability, the account(s) behind it and who connected
 * them, what was granted, which agents may use it, the latest access lines (usage journal, phone log — real lines only;
 * « aucun journal » when none is kept for that kind of app) and the existing ways to reconnect or disconnect it.
 */
export function AppPage({ id }: { id: string }) {
  const t = useT();
  const res = useServerData(`/apps/${encodeURIComponent(id)}`, (raw) => (raw && typeof raw === "object" ? parseApp((raw as { app?: unknown }).app) : null), APP_EVENTS);
  const back = () => openApp(null);
  useEffect(() => { document.getElementById("app-title")?.focus({ preventScroll: true }); }, [id]);
  const app = res.data;
  const title = app ? appName(app, t) : t("dest.apps");
  return (
    <section className="main dest-page app-page" aria-labelledby="app-title">
      <header className="work-page-head">
        <IconButton icon="arrowLeft" label={t("apps.back")} className="work-back" onClick={back} />
        {app && <span className="app-card-icon" aria-hidden="true"><Icon name={appIcon(app) as IconName} size={22} /></span>}
        <div className="work-page-title">
          <h1 id="app-title" tabIndex={-1}>{title}</h1>
          {app && <div className="app-page-state"><CapabilityStateChip state={app.capability.state} /><span className="muted">{capabilityReason({ ...app.capability, params: { ...app.capability.params, name: title } }, t)}</span></div>}
        </div>
        {app && <AppActions app={app} onGone={() => { res.reload(); back(); }} />}
      </header>
      <div className="dest-body">
        {res.notFound ? <Empty icon="plug" title={t("apps.goneTitle")}>{t("apps.goneText")}</Empty>
          : res.error && !app ? <div className="home-error"><ErrorNote>{res.error}</ErrorNote><button type="button" className="btn btn-small" onClick={res.reload}>{t("cap.action.retry")}</button></div>
          : !app ? <Loading label={t("apps.loading")} />
          : <AppDetail app={app} />}
      </div>
    </section>
  );
}

/**
 * Reconnect or manage with the existing screens (tool catalogue, an agent's channels). « Déconnecter » really disconnects:
 * after the two-step confirmation, the same calls as the catalogue (DELETE /connectors/:id for a tool server,
 * DELETE /native/accounts/:id for a signed-in account, which asks the vendor to revoke the token), then the lists are read again.
 */
function AppActions({ app, onGone }: { app: AppEntry; onGone: () => void }) {
  const t = useT();
  const s = useStore.getState();
  const [error, setError] = useState<string | null>(null);
  const disconnect = async () => {
    setError(null);
    try {
      await api("DELETE", app.kind === "account" ? `/native/accounts/${encodeURIComponent(app.id)}` : `/connectors/${encodeURIComponent(app.id)}`);
    } catch (e) {
      setError(errText(e));
      return;
    }
    void (app.kind === "account" ? s.loadNative() : s.loadConnectors());
    onGone();
  };
  // Social Studio owns this existing account. Never route it through a second native connection or deletion API.
  if (app.kind === "account" && app.id.startsWith("social-sa_") && app.app?.startsWith("social-")) {
    return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => s.setView("social")}>{t("apps.manageApp")}</button></div>;
  }
  const first = app.agents.find((a) => a.allowed)?.botId ?? app.agents[0]?.botId;
  if (app.kind === "tool" || app.kind === "account") {
    const catalogId = app.kind === "account" ? `native-${app.app}` : app.app ?? undefined;
    const needs = app.capability.state === "needs_setup";
    return (
      <div className="dest-head-actions">
        <button type="button" className={`btn btn-small ${needs ? "btn-primary" : ""}`} onClick={() => s.openModal({ kind: "connectors", catalogId })}>{t(needs ? "apps.reconnect" : "apps.manageApp")}</button>
        <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("apps.disconnect")} confirmLabel={t("native.confirmDisconnect")} busyLabel={t("connector.removing")} onConfirm={disconnect} />
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    );
  }
  // The historical Twilio settings screen is absent from FIN03; never offer a dead route.
  if (app.kind === "telephony") return null;
  if (app.kind === "channel" && first) return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => s.openBotSettings(first, app.app === "telegram" ? "telegram" : "channels")}>{t("apps.manageApp")}</button></div>;
  if (app.kind === "trigger" && first) return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => s.openBotSettings(first, "routines")}>{t("apps.manageApp")}</button></div>;
  return null;
}

const LOG_STATUS = new Set(["done", "failed", "uncertain", "denied", "delivered", "completed", "unanswered", "refused"]);
const ACCOUNT_TONE = { ready: "ok", needs_auth: "warn", error: "danger", connecting: "info" } as const;
const ACCOUNT_ICON = { ready: "check", needs_auth: "wrench", error: "alert", connecting: "clock" } as const;

function AppDetail({ app }: { app: AppEntry }) {
  const t = useT();
  const now = Date.now();
  return (
    <>
      <section className="home-section" aria-labelledby="app-accounts">
        <header className="home-section-head"><h2 id="app-accounts">{t(app.kind === "channel" ? "apps.page.connections" : "apps.page.accounts")}</h2></header>
        {app.accounts.length ? (
          <ul className="app-rows">
            {app.accounts.map((a, i) => (
              <li key={i} className="app-row">
                <span className="app-row-main"><strong>{a.label}</strong>{a.identity && a.identity !== a.label && <span className="muted">{a.identity}</span>}</span>
                <span className="app-row-meta">{a.connectedAt ? t("apps.page.connectedBy", { who: a.connectedBy, when: relTime(a.connectedAt, now) }) : t("apps.page.connectedByOnly", { who: a.connectedBy })}</span>
                <StatusChip tone={ACCOUNT_TONE[a.status]} icon={ACCOUNT_ICON[a.status]}>{t(`apps.status.${a.status}` as Key)}</StatusChip>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t("apps.page.noAccount")}</p>}
      </section>
      <section className="home-section" aria-labelledby="app-scopes">
        <header className="home-section-head"><h2 id="app-scopes">{t(`apps.page.scopes.${app.kind}` as Key)}</h2>{app.scopes.length > 0 && <span className="home-count">{app.scopes.length}</span>}</header>
        {app.scopes.length ? (
          <ul className="app-scopes">
            {app.scopes.map((s, i) => (
              <li key={i} className="app-scope">
                <code dir="ltr">{s.name}</code>
                {s.readOnly !== null && <span className={`chip ${s.readOnly ? "" : "is-warn"}`}>{t(s.readOnly ? "apps.scope.read" : "apps.scope.write")}</span>}
                {s.detail && <span className="muted">{scopeDetail(s.detail, t)}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t(`apps.page.noScope.${app.kind}` as Key)}</p>}
      </section>
      <section className="home-section" aria-labelledby="app-agents">
        <header className="home-section-head"><h2 id="app-agents">{t("apps.page.agents")}</h2></header>
        {app.agents.length ? (
          <ul className="app-rows">
            {app.agents.map((a) => (
              <li key={a.botId} className="app-row">
                <span className="app-row-main"><button type="button" className="link-btn" onClick={() => openAgent(a.botId)}>{a.name}</button>{a.detail && <span className="muted" dir="auto">{a.detail}</span>}</span>
                <StatusChip tone={a.allowed ? "ok" : "neutral"} icon={a.allowed ? "check" : "lock"}>{t(a.allowed ? "apps.agent.allowed" : "apps.agent.notAllowed")}</StatusChip>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t("apps.page.noAgent")}</p>}
      </section>
      <section className="home-section" aria-labelledby="app-log">
        <header className="home-section-head"><h2 id="app-log">{t("apps.page.log")}</h2></header>
        {app.log === null ? <p className="muted">{t("apps.page.noLogKept")}</p>
          : !app.log.length ? <p className="muted">{t("apps.page.noLog")}</p>
          : (
            <ol className="app-log">
              {app.log.map((l, i) => {
                const key = logKey(l.code);
                return (
                  <li key={i} className="app-log-line">
                    <time dateTime={new Date(l.at).toISOString()} className="muted">{relTime(l.at, now)}</time>
                    <span className="app-log-bot">{l.botName}</span>
                    <span className="app-log-what" dir="auto">{key ? `${t(key as Key)} · ${l.what}` : l.what}</span>
                    <span className="chip">{LOG_STATUS.has(l.status) ? t(`apps.logStatus.${l.status}` as Key) : l.status}</span>
                  </li>
                );
              })}
            </ol>
          )}
        <p className="dest-note"><Icon name="info" size={14} />{t(app.kind === "telephony" ? "apps.page.logPhone" : "apps.page.logJournal")}</p>
      </section>
    </>
  );
}

/** A phone line's uses (`voice,sms`) or a group's place (`Juno · allowed`) in words. */
function scopeDetail(detail: string, t: (k: Key) => string): string {
  if (/^(voice|sms)(,(voice|sms))?$/.test(detail)) return detail.split(",").map((d) => t(`apps.line.${d}` as Key)).join(" · ");
  return detail;
}
