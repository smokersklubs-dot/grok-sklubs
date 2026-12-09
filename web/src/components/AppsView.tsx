import { useEffect } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { agentsUsing, APP_EVENTS, appIcon, appName, catalogGroups, parseAppsView } from "../lib/appsKnowledge";
import { useServerData } from "../lib/useServerData";
import { openApp, useWorkRoute } from "../lib/workRoute";
import { countStates, sortCapabilities, type Capability, type OptionDestination } from "../../../server/src/clientshared/capabilities";
import { OPTION_ROWS } from "../../../server/src/clientshared/optionscatalog";
import type { AppCatalogEntry, AppEntry } from "../../../server/src/apptypes";
import { capabilityReason, CapabilityRow, CapabilityStateChip, runCapabilityAction, actionLabel } from "./Capability";
import { AppPage } from "./AppPage";
import { DestinationHeader } from "./DestinationNav";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading } from "./ui";
import "./AppsKnowledge.css";

/**
 * Applications (docs/experience/MISE-EN-OEUVRE.md, lots A and D): the apps connected to the account, each opening its own
 * page (`?view=apps&app=<id>`, AppPage.tsx: accounts, permissions, agents, access log), the devices and services of the
 * capability projection, the catalogue of the apps not connected yet (« à configurer », with the existing connect
 * flows), and what the product does not do yet (« non livrée ») from the 142 rows of the dossier's catalogue.
 */
export function AppsView() {
  const app = useWorkRoute((w) => w.app);
  return app ? <AppPage id={app} /> : <AppsCatalogue />;
}

function AppsCatalogue() {
  const t = useT();
  const caps = useCapabilities();
  const online = useStore((s) => s.online);
  const apps = useServerData("/apps", parseAppsView, APP_EVENTS);
  const { openModal, loadNative } = useStore.getState();
  useEffect(() => { void loadNative(); }, [loadNative]);
  const devices = sortCapabilities(caps.list.filter((c) => ["devices", "push", "voice"].includes(c.id)));
  const services = sortCapabilities(caps.list.filter((c) => ["images", "video", "computer"].includes(c.id)));
  const reload = () => { caps.reload(); apps.reload(); };
  return (
    <section className="main dest-page apps-view" aria-labelledby="apps-title">
      <DestinationHeader titleId="apps-title" title={t("dest.apps")} lead={t("apps.lead")} actions={
        <>
          <IconButton icon="refresh" label={t("cap.action.retry")} onClick={reload} />
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "connectors" })}>{t("apps.add")}</button>
        </>
      } />
      <div className="dest-body">
        {!online && <p className="home-offline" role="status"><Icon name="alert" size={14} />{t("apps.offline")}</p>}
        <section className="home-section" aria-labelledby="apps-connected">
          <header className="home-section-head"><h2 id="apps-connected">{t("apps.connected")}</h2>{apps.data && <span className="home-count">{apps.data.apps.length}</span>}</header>
          {apps.error && !apps.data ? <div className="home-error"><ErrorNote>{apps.error}</ErrorNote><button type="button" className="btn btn-small" onClick={apps.reload}>{t("cap.action.retry")}</button></div>
            : !apps.data ? <Loading label={t("apps.loading")} />
            : apps.data.apps.length ? <ul className="app-grid">{apps.data.apps.map((a) => <AppCard key={a.id} app={a} />)}</ul>
            : <Empty icon="plug" title={t("apps.noTool")}>{t("apps.noToolHint")}</Empty>}
        </section>
        <section className="home-section" aria-labelledby="apps-devices">
          <header className="home-section-head"><h2 id="apps-devices">{t("apps.devices")}</h2></header>
          {!caps.ready ? <Loading /> : <ul className="cap-list">{devices.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
        </section>
        <section className="home-section" aria-labelledby="apps-services">
          <header className="home-section-head"><h2 id="apps-services">{t("apps.services")}</h2></header>
          {!caps.ready ? <Loading /> : <ul className="cap-list">{services.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
        </section>
        {apps.data && apps.data.catalog.length > 0 && <CatalogSection entries={apps.data.catalog} reload={reload} />}
        {caps.ready && <OptionsSection options={caps.options} failed={caps.failed} reload={caps.reload} />}
      </div>
    </section>
  );
}

function AppCard({ app }: { app: AppEntry }) {
  const t = useT();
  const use = agentsUsing(app);
  const who = app.accounts.map((a) => a.identity || a.label).filter(Boolean).slice(0, 2).join(" · ");
  const name = appName(app, t);
  return (
    <li className={`app-card is-${app.capability.state}`}>
      <div className="app-card-head">
        <span className="app-card-icon" aria-hidden="true"><Icon name={appIcon(app) as IconName} size={20} /></span>
        <div className="app-card-id">
          <h3 className="app-card-name">{name}</h3>
          <CapabilityStateChip state={app.capability.state} />
        </div>
      </div>
      {who && <p className="app-card-line"><Icon name="user" size={13} /><span>{who}</span></p>}
      {use.total > 0 && <p className="app-card-line"><Icon name="users" size={13} /><span>{t("apps.usedBy", { n: use.n, total: use.total })}</span></p>}
      {app.capability.state !== "available" && <p className="app-card-why">{capabilityReason(app.capability, t)}</p>}
      <button type="button" className="btn btn-small" onClick={() => openApp(app.id)}>{t("apps.open")}<span className="sr-only"> — {name}</span></button>
    </li>
  );
}

function CatalogSection({ entries, reload }: { entries: AppCatalogEntry[]; reload: () => void }) {
  const t = useT();
  return (
    <section className="home-section" aria-labelledby="apps-catalog">
      <header className="home-section-head"><h2 id="apps-catalog">{t("apps.catalog")}</h2><span className="home-count">{entries.length}</span></header>
      <p className="dest-lead">{t("apps.catalogLead")}</p>
      {catalogGroups(entries).map((g) => (
        <div key={g.key} className="app-catalog-group">
          <h3 className="app-catalog-title">{g.key === "channels" ? t("apps.group.channels") : g.key === "native" ? t("apps.group.native") : g.key}</h3>
          <ul className="cap-list">
            {g.entries.map((c) => {
              const name = c.kind === "telephony" ? t("cap.name.telephony") : c.id === "channel-email" ? t("cap.name.email") : c.name;
              return (
                <li key={c.id} className={`cap-row is-${c.capability.state}`}>
                  <span className="cap-row-icon" aria-hidden="true"><Icon name={(c.kind === "channel" ? "chat" : c.kind === "telephony" ? "phone" : c.kind === "native" ? "mail" : "plug") as IconName} size={18} /></span>
                  <span className="cap-row-text">
                    <span className="cap-row-title"><span className="cap-row-name">{name}</span><CapabilityStateChip state={c.capability.state} /></span>
                    <span className="cap-row-reason">{c.description || capabilityReason({ ...c.capability, params: { ...c.capability.params, name } }, t)}</span>
                  </span>
                  {c.capability.action && <button type="button" className="btn btn-small" onClick={() => runCapabilityAction(c.capability.action!, reload)} aria-label={`${t("apps.connect")} — ${name}`}>{t("apps.connect")}</button>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

const DESTS: OptionDestination[] = ["home", "conversations", "missions", "creations", "knowledge", "agents", "apps", "settings"];

/** What the product does not do yet, and the limits of the providers, from the dossier's 142 rows (server projection). */
function OptionsSection({ options, failed, reload }: { options: Capability[]; failed: boolean; reload: () => void }) {
  const t = useT();
  if (failed || !options.length) return (
    <section className="home-section" aria-labelledby="apps-options">
      <header className="home-section-head"><h2 id="apps-options">{t("apps.options")}</h2></header>
      <div className="home-error"><ErrorNote>{t("cap.reason.loadFailed")}</ErrorNote><button type="button" className="btn btn-small" onClick={reload}>{t("cap.action.retry")}</button></div>
    </section>
  );
  const counts = countStates(options);
  const later = options.filter((c) => c.state === "not_delivered");
  const limits = options.filter((c) => c.state === "not_supported");
  const partial = options.filter((c) => c.reason === "optPartial");
  const dest = (c: Capability) => String(c.params?.destination ?? "settings") as OptionDestination;
  const byDest = (list: Capability[]) => DESTS.map((d) => ({ d, list: list.filter((c) => dest(c) === d) })).filter((g) => g.list.length);
  return (
    <section className="home-section" aria-labelledby="apps-options">
      <header className="home-section-head"><h2 id="apps-options">{t("apps.options")}</h2></header>
      <p className="dest-lead">{tn("apps.optionsLead", OPTION_ROWS.length, { ready: counts.available })}</p>
      <ul className="option-counts" aria-label={t("apps.options")}>
        {(["available", "needs_setup", "not_allowed", "not_delivered", "not_supported"] as const).map((s) => (
          <li key={s}><CapabilityStateChip state={s} /><strong>{counts[s]}</strong></li>
        ))}
      </ul>
      <OptionList title={t("apps.notDelivered")} groups={byDest(later)} t={t} open />
      {partial.length > 0 && <OptionList title={t("apps.partial")} groups={byDest(partial)} t={t} />}
      <OptionList title={t("apps.providerLimits")} groups={byDest(limits)} t={t} />
    </section>
  );
}

function OptionList({ title, groups, t, open = false }: { title: string; groups: { d: OptionDestination; list: Capability[] }[]; t: (k: Key, p?: Record<string, string | number>) => string; open?: boolean }) {
  if (!groups.length) return null;
  return (
    <details className="option-block" open={open}>
      <summary>{title} <span className="home-count">{groups.reduce((n, g) => n + g.list.length, 0)}</span></summary>
      {groups.map((g) => (
        <div key={g.d} className="option-group">
          <h3 className="app-catalog-title">{t(`apps.dest.${g.d}` as Key)}</h3>
          <ul className="option-list">
            {g.list.map((c) => (
              <li key={c.id} className="option-row">
                <span className="option-name">{t(`opt.${c.id.slice(4)}` as Key)}</span>
                <span className="option-meta"><CapabilityStateChip state={c.state} /><span className="muted">{c.id.slice(4)}</span></span>
                {c.action && <button type="button" className="btn btn-small btn-ghost" onClick={() => runCapabilityAction(c.action!, () => undefined)}>{actionLabel(c, t)}</button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}
