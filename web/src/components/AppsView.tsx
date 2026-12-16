import { useEffect, useState } from "react";
import { OwnerKpis } from "./OwnerOverview";
import { BotAvatar } from "./Avatar";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { badgeColor, badgeLetters } from "../lib/appBadge";
import { categoriesOf, filterCatalog } from "../lib/appsFilter";
import { agentsUsing, APP_EVENTS, appIcon, appName, catalogGroups, parseAppsView } from "../lib/appsKnowledge";
import { useServerData } from "../lib/useServerData";
import { openApp, useWorkRoute } from "../lib/workRoute";
import { countStates, sortCapabilities, type Capability, type OptionDestination } from "../../../server/src/clientshared/capabilities";
import { OPTION_ROWS } from "../../../server/src/clientshared/optionscatalog";
import type { AppCatalogEntry, AppEntry } from "../../../server/src/apptypes";
import { capabilityReason, CapabilityRow, CapabilityStateChip, runCapabilityAction, actionLabel } from "./Capability";
import { AppPage } from "./AppPage";
import { AppsTemplates } from "./AppsTemplates";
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
  return app ? <AppPage key={app} id={app} /> : <AppsCatalogue />;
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
  const authorized = new Set((apps.data?.apps ?? []).flatMap(a=>a.agents.filter(x=>x.allowed).map(x=>x.botId)));
  const listedAgents = new Set((apps.data?.apps ?? []).flatMap(a=>a.agents.map(x=>x.botId)));
  const channels = (apps.data?.apps ?? []).filter(a=>(a.kind==="channel"||a.kind==="telephony")&&a.capability.state==="available").length;
  const known=online&&!!apps.data&&!apps.error;
  return (
    <section className="main dest-page apps-view" aria-labelledby="apps-title">
      <DestinationHeader titleId="apps-title" title={t("dest.apps")} badge={t("ownerUI.integrations")} lead={t("apps.lead")} actions={
        <>
          <IconButton icon="refresh" label={t("cap.action.retry")} onClick={reload} />
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "connectors" })}>{t("apps.add")}</button>
        </>
      } />
      <div className="dest-body owner-app-grid">
        <OwnerKpis page="apps" curves={false} labelFirst items={[{icon:"plug",label:t("apps.connected"),value:known?apps.data!.apps.length:null},{icon:"layers",label:t("ownerUI.authorized"),value:known?authorized.size+" / "+listedAgents.size:null,hvalue:known?authorized.size:null,tone:"warn",pill:known?{tone:"violet",text:t("ownerUI.kpiManage")}:undefined,onClick:()=>openModal({kind:"connectors"})},{icon:"bolt",label:t("ownerUI.channels"),value:known?channels:null,pill:known&&channels?{tone:"ok",icon:"check",text:t("ownerUI.kpiOperational")}:undefined},{icon:"layers",label:t("ownerUI.services"),value:online&&caps.ready&&!caps.failed?services.length:null,pill:online&&caps.ready&&!caps.failed&&services.some(c=>c.state==="available")?{tone:"violet",icon:"check",text:t("ownerUI.kpiAvailable")}:undefined}]}/>
        {!online && <p className="home-offline" role="status"><Icon name="alert" size={14} />{t("apps.offline")}</p>}
        <section className="home-section" aria-labelledby="apps-connected">
          <header className="home-section-head"><h2 id="apps-connected"><Icon name="plug" size={19}/>{t("apps.connected")}</h2>{apps.data && <span className="home-count">{apps.data.apps.length}</span>}</header>
          {apps.error && !apps.data ? <div className="home-error"><ErrorNote>{apps.error}</ErrorNote><button type="button" className="btn btn-small" onClick={apps.reload}>{t("cap.action.retry")}</button></div>
            : !apps.data ? <Loading label={t("apps.loading")} />
            : apps.data.apps.length ? <ul className="app-grid">{apps.data.apps.map((a) => <AppCard key={a.id} app={a} />)}</ul>
            : <Empty icon="plug" title={t("apps.noTool")}>{t("apps.noToolHint")}</Empty>}
        </section>
        <section className="home-section" aria-labelledby="apps-devices">
          <header className="home-section-head"><h2 id="apps-devices"><Icon name="layers" size={19}/>{t("apps.devices")}</h2></header>
          {!caps.ready ? <Loading /> : <ul className="cap-list">{devices.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
        </section>
        <section className="home-section" aria-labelledby="apps-services">
          <header className="home-section-head"><h2 id="apps-services"><Icon name="play" size={19}/>{t("apps.services")}</h2></header>
          {!caps.ready ? <Loading /> : <ul className="cap-list">{services.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
        </section>
        {apps.data && apps.data.catalog.length > 0 && <CatalogSection entries={apps.data.catalog} reload={reload} />}
        <AppsTemplates />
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
  const bots=useStore(s=>s.bots);const allowed=app.agents.filter(a=>a.allowed);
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
      {/* No name is written beside these avatars: each one says « <name>, <state> » (not `named`), in a labelled group. */}
      <div className="owner-app-avatars" role="group" aria-label={t("ownerUI.authorized")}>{allowed.slice(0,4).map(a=>bots[a.botId]?<BotAvatar key={a.botId} bot={bots[a.botId]} size={23}/>:null)}{allowed.length>4&&<span className="home-count">+{allowed.length-4}</span>}</div>
      <div className="owner-app-actions"><button type="button" className="btn btn-small" onClick={() => openApp(app.id)}>{t("apps.open")}<Icon name="external" size={14}/><span className="sr-only"> — {name}</span></button><button type="button" className="icon-btn" aria-label={t("apps.manageApp")+" — "+name} onClick={()=>openApp(app.id)}><Icon name="more" size={17}/></button></div>
    </li>
  );
}

function CatalogSection({ entries, reload }: { entries: AppCatalogEntry[]; reload: () => void }) {
  const t = useT();
  const [expanded,setExpanded]=useState(false);
  const [q,setQ]=useState("");
  const [cat,setCat]=useState("");
  const active=!!q.trim()||!!cat;
  const matches=filterCatalog(entries,q,cat);
  const groups=catalogGroups(matches);
  const visible=expanded||active?groups:catalogGroups(groups.flatMap(g=>g.entries).slice(0,3));
  const label=(k:string)=>k==="channels"?t("apps.group.channels"):k==="native"?t("apps.group.native"):k;
  return (
    <section className="home-section" aria-labelledby="apps-catalog">
      <header className="home-section-head"><h2 id="apps-catalog"><Icon name="plug" size={18}/>{t("apps.catalog")}</h2><span className="home-count">{entries.length}</span></header>
      <p className="dest-lead">{t("apps.catalogLead")}</p>
      <div className="app-search">
        <input className="input" type="search" value={q} maxLength={80} aria-label={t("apps.search")} placeholder={t("apps.search")} onChange={(e)=>setQ(e.target.value)} />
        <ul className="app-chips" aria-label={t("apps.filterBy")}>
          <li><button type="button" className={"owner-filter "+(cat===""?"is-active":"")} aria-pressed={cat===""} onClick={()=>setCat("")}>{t("ownerUI.all")}</button></li>
          {categoriesOf(entries).map((g)=><li key={g.key}><button type="button" className={"owner-filter "+(cat===g.key?"is-active":"")} aria-pressed={cat===g.key} onClick={()=>setCat(cat===g.key?"":g.key)}>{label(g.key)} <strong>{g.n}</strong></button></li>)}
        </ul>
        {active&&<p className="app-search-count" role="status">{matches.length?t("apps.shown",{n:matches.length}):t("apps.noMatch",{q:q.trim()||label(cat)})}</p>}
      </div>
      {visible.map((g) => (
        <div key={g.key} className="app-catalog-group">
          {(expanded||active)&&<h3 className="app-catalog-title">{label(g.key)}</h3>}
          <ul className="cap-list">
            {g.entries.map((c) => {
              const name = c.kind === "telephony" ? t("cap.name.telephony") : c.id === "channel-email" ? t("cap.name.email") : c.name;
              return (
                <li key={c.id} className={`cap-row is-${c.capability.state}`}>
                  <span className="cap-row-icon app-badge" aria-hidden="true" style={{background:badgeColor(c.id)}}>{badgeLetters(name)}</span>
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
      {!active&&entries.length>3&&<button type="button" className="link" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?t("common.close"):t("ownerUI.more")} ({entries.length})<Icon name="chevronRight" size={14}/></button>}
    </section>
  );
}

const DESTS: OptionDestination[] = ["home", "conversations", "missions", "creations", "knowledge", "agents", "apps", "settings"];

/** What the product does not do yet, and the limits of the providers, from the dossier's 142 rows (server projection). */
function OptionsSection({options,failed,reload}:{options:Capability[];failed:boolean;reload:()=>void}){
 const t=useT();
 const [filter,setFilter]=useState<"all"|Capability["state"]>("all");
 const [expanded,setExpanded]=useState(false);
 const counts=countStates(options);
 const filtered=filter==="all"?options:options.filter(c=>c.state===filter);
 const visible=expanded?filtered:filtered.slice(0,4);
 const byDest=(list:Capability[])=>DESTS.map(d=>({d,list:list.filter(c=>String(c.params?.destination??"settings")===d)})).filter(g=>g.list.length);
 return <section className="home-section" aria-labelledby="apps-options">
 <header className="home-section-head"><h2 id="apps-options"><Icon name="layers" size={19}/>{t("apps.options")}</h2><button className="btn btn-small" type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?t("common.close"):t("ownerUI.fullCatalog")}<Icon name="chevronRight" size={14}/></button></header>
 {failed||!options.length?<div className="home-error"><ErrorNote>{t("cap.reason.loadFailed")}</ErrorNote><button type="button" className="btn btn-small" onClick={reload}>{t("cap.action.retry")}</button></div>:<>
 <p className="dest-lead">{tn("apps.optionsLead",OPTION_ROWS.length,{ready:counts.available})}</p>
 <ul className="option-counts"><li><button type="button" className={"owner-filter "+(filter==="all"?"is-active":"")} aria-pressed={filter==="all"} onClick={()=>setFilter("all")}>{t("ownerUI.all")} <strong>{options.length}</strong></button></li>{(["available","needs_setup","not_allowed","not_delivered","not_supported","temporarily_unavailable"] as const).map(state=><li key={state}><button type="button" className={"owner-filter "+(filter===state?"is-active":"")} aria-pressed={filter===state} onClick={()=>setFilter(state)}><CapabilityStateChip state={state}/><strong>{counts[state]}</strong></button></li>)}</ul>
 {expanded?<><OptionList title={t("apps.options")} groups={byDest(visible)} t={t} open/>{filter==="all"&&<OptionList title={t("apps.partial")} groups={byDest(options.filter(c=>c.reason==="optPartial"))} t={t}/>}</>:<ul className="option-list">{visible.map(c=><li key={c.id} className="option-row"><span className="option-name">{t(("opt."+c.id.slice(4)) as Key)}</span><CapabilityStateChip state={c.state}/><span className="muted small">{c.id.slice(4)}</span>{c.action&&<button type="button" className="btn btn-small" onClick={()=>runCapabilityAction(c.action!,reload)}>{actionLabel(c,t)}</button>}</li>)}</ul>}</>}
 </section>;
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
