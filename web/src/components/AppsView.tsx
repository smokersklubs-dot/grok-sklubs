import { useEffect, useState, type CSSProperties } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { badgeColor, badgeLetters } from "../lib/appBadge";
import { categoriesOf, filterCatalog } from "../lib/appsFilter";
import { agentsUsing, APP_EVENTS, appIcon, appName, parseAppsView } from "../lib/appsKnowledge";
import { useServerData } from "../lib/useServerData";
import { openApp, useWorkRoute } from "../lib/workRoute";
import { countStates, sortCapabilities, type Capability, type CapabilityState } from "../../../server/src/clientshared/capabilities";
import { OPTION_ROWS } from "../../../server/src/clientshared/optionscatalog";
import type { AppCatalogEntry, AppEntry, MarketplaceEntry } from "../../../server/src/apptypes";
import { capabilityReason, CapabilityRow, CapabilityStateChip, runCapabilityAction, actionLabel } from "./Capability";
import { AppPage } from "./AppPage";
import { ActivepiecesCatalog } from "./ActivepiecesCatalog";
import { ComposioCatalog } from "./ComposioCatalog";
import { McpDiscovery } from "./McpDiscovery";
import { OpenApiImport } from "./OpenApiImport";
import { AppsTemplates } from "./AppsTemplates";
import { BotAvatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading } from "./ui";
import { XCard, XHeader, XPage, XPill, XStat } from "./XField";
import "./AppsKnowledge.css";

/**
 * Applications (docs/experience/MISE-EN-OEUVRE.md, lots A and D; drawn after the owner's mockup,
 * docs/experience/XFIELD-PAGES.md): the counts (apps connected, agents allowed to use one, devices and channels that
 * work, creation services ready), the apps connected to the account — each with its agents' companions and opening its
 * own page (`?view=apps&app=<id>`, AppPage.tsx: accounts, permissions, agents, access log) —, the devices and channels
 * and the creation services of the capability projection, the catalogue of the apps not connected yet (« à configurer »,
 * with the existing connect flows), and « Ce que fait l'application »: the 142 rows of the dossier's catalogue, filtered
 * by state (available, to set up, not allowed, coming, provider limits).
 */
export function AppsView() {
  const app = useWorkRoute((w) => w.app);
  const [section,setSection]=useState<"shop"|"mine">("shop");
  return app ? <AppPage key={app} id={app} /> : <AppsCatalogue section={section} onSection={setSection} />;
}

function AppsCatalogue({section,onSection}:{section:"shop"|"mine";onSection:(s:"shop"|"mine")=>void}) {
  const t = useT();
  const caps = useCapabilities();
  const online = useStore((s) => s.online);
  const apps = useServerData("/apps", parseAppsView, APP_EVENTS);
  const { openModal, loadNative } = useStore.getState();
  useEffect(() => { void loadNative(); }, [loadNative]);
  const devices = sortCapabilities(caps.list.filter((c) => ["devices", "push", "voice"].includes(c.id)));
  const services = sortCapabilities(caps.list.filter((c) => ["images", "video", "computer"].includes(c.id)));
  const reload = () => { caps.reload(); apps.reload(); };
  const list = apps.data?.apps ?? [];
  // Unknown counts (offline, an error) show « — ». The agents allowed to use at least one app, of the agents the apps list;
  // the channels (and telephony) that work; the creation services ready.
  const known = online && !!apps.data && !apps.error;
  const capsKnown = online && caps.ready && !caps.failed;
  const allowed = new Set(list.flatMap((a) => a.agents.filter((x) => x.allowed).map((x) => x.botId)));
  const listed = new Set(list.flatMap((a) => a.agents.map((x) => x.botId)));
  const channels = list.filter((a) => (a.kind === "channel" || a.kind === "telephony") && a.capability.state === "available").length;
  const ok = (l: Capability[]) => l.filter((c) => c.state === "available").length;
  return (
    <XPage className="apps-view" labelledBy="apps-title">
      <XHeader titleId="apps-title" title={t("dest.apps")} badge={t("xf.apps.badge")} lead={t("apps.lead")} actions={
        <>
          <IconButton icon="refresh" label={t("cap.action.retry")} onClick={reload} className="xf-icon-soft" />
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "connectors" })}><Icon name="plus" size={18} />{t("apps.add")}</button>
        </>
      } />
      <div className="dest-body">
        {!online && <p className="home-offline" role="status"><Icon name="alert" size={14} />{t("apps.offline")}</p>}
        <nav className="apps-market-tabs" aria-label={t("dest.apps")}>
          <button type="button" className={section==="shop"?"is-active":""} aria-pressed={section==="shop"} onClick={()=>onSection("shop")}>{t("apps.market.shop")}{apps.data?.marketplace&&<span>{apps.data.marketplace.length}</span>}</button>
          <button type="button" className={section==="mine"?"is-active":""} aria-pressed={section==="mine"} onClick={()=>onSection("mine")}>{t("apps.market.mine")}{known&&<span>{list.length}</span>}</button>
        </nav>
        {section==="shop" ? (
          apps.data?.marketplace ? <><OpenApiImport online={known}/><McpDiscovery online={known}/><ComposioCatalog online={known} connectAvailable={apps.data.marketplace.some(c=>c.id==="composio-connect")}/><ActivepiecesCatalog online={known}/><MarketplaceSection entries={apps.data.marketplace} connections={list} known={known} reload={reload}/></>
            : !apps.data&&!apps.error ? <Loading label={t("apps.loading")}/>
            : <div className="home-error"><ErrorNote>{apps.error??t("cap.reason.loadFailed")}</ErrorNote><button type="button" className="btn btn-small" onClick={reload}>{t("cap.action.retry")}</button></div>
        ) : <>
        <div className="xf-stats" role="list">
          <div role="listitem"><XStat compact index={0} icon="plug" tone="violet" label={t("apps.connected")} value={known ? list.filter(a=>a.capability.state==="available").length : null} /></div>
          <div role="listitem"><XStat compact index={1} icon="layers" tone="sun" label={t("xf.apps.agentsAllowed")} value={known ? allowed.size : null} total={listed.size} onClick={() => openModal({ kind: "connectors" })} /></div>
          <div role="listitem"><XStat compact index={2} icon="bolt" tone="violet" label={t("ownerUI.channels")} value={known ? channels : null}
            pill={known && channels > 0 ? <XPill tone="mint" icon="check">{t("xf.pill.operational")}</XPill> : undefined} /></div>
          <div role="listitem"><XStat compact index={3} icon="image" tone="violet" label={t("apps.services")} value={capsKnown ? ok(services) : null} total={services.length}
            pill={capsKnown && ok(services) > 0 ? <XPill tone="violet" icon="check">{t("cap.state.available")}</XPill> : undefined} /></div>
        </div>

        <XCard id="apps-connected" icon="plug" title={t("apps.market.mine")} count={list.length} index={4} className="is-quiet">
          {apps.error && !apps.data ? <div className="home-error"><ErrorNote>{apps.error}</ErrorNote><button type="button" className="btn btn-small" onClick={apps.reload}>{t("cap.action.retry")}</button></div>
            : !apps.data ? <Loading label={t("apps.loading")} />
            : list.length ? <ul className="app-grid xf-app-grid">{list.map((a, i) => <AppCard key={a.id} app={a} index={i} />)}</ul>
            : <Empty icon="plug" title={t("apps.noTool")}>{t("apps.noToolHint")}</Empty>}
        </XCard>

        <div className="xf-grid-even">
          <XCard id="apps-devices" icon="layers" title={t("apps.devices")} index={5}>
            {!caps.ready ? <Loading /> : <ul className="cap-list xf-cap-list">{devices.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
          </XCard>
          <XCard id="apps-services" icon="play" title={t("apps.services")} index={6}>
            {!caps.ready ? <Loading /> : <ul className="cap-list xf-cap-list">{services.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
          </XCard>
        </div>

        <div className="xf-grid-2">
          {apps.data && apps.data.catalog.some(c=>c.kind==="channel"||c.kind==="telephony") ? <CatalogSection entries={apps.data.catalog.filter(c=>c.kind==="channel"||c.kind==="telephony")} reload={reload} /> : <span />}
          <AppsTemplates />
          {caps.ready && <OptionsSection options={caps.options} failed={caps.failed} reload={caps.reload} />}
        </div>
        </>}
      </div>
    </XPage>
  );
}

/** One storefront, backed by the authoritative connector catalogue; no other install or sign-in logic here. */
function MarketplaceSection({entries,connections,known,reload}:{entries:MarketplaceEntry[];connections:AppEntry[];known:boolean;reload:()=>void}){
  const t=useT(),[q,setQ]=useState(""),[category,setCategory]=useState("");
  const categories=[...new Set(entries.map(c=>c.category))].sort((a,b)=>a.localeCompare(b));
  const shown=filterCatalog(entries,q,"").filter(c=>!category||c.category===category) as MarketplaceEntry[];
  const byId=new Map(connections.map(c=>[c.id,c]));
  return <section className="apps-market" aria-labelledby="apps-market-title">
    <div className="apps-market-head"><h2 id="apps-market-title">{t("apps.market.shop")}</h2><p className="muted">{t("apps.market.lead")}</p></div>
    {!known&&<div className="home-error" role="status"><ErrorNote>{t("cap.reason.loadFailed")}</ErrorNote><button type="button" className="btn btn-small" onClick={reload}>{t("cap.action.retry")}</button></div>}
    <div className="app-search apps-market-search">
      <input className="input" type="search" value={q} maxLength={80} aria-label={t("apps.search")} placeholder={t("apps.search")} onChange={e=>setQ(e.target.value)}/>
      <ul className="app-chips" aria-label={t("apps.filterBy")}>
        <li><button type="button" className={"owner-filter "+(!category?"is-active":"")} aria-pressed={!category} onClick={()=>setCategory("")}>{t("ownerUI.all")} <strong>{entries.length}</strong></button></li>
        {categories.map(cat=><li key={cat}><button type="button" className={"owner-filter "+(category===cat?"is-active":"")} aria-pressed={category===cat} onClick={()=>setCategory(category===cat?"":cat)}>{cat} <strong>{entries.filter(c=>c.category===cat).length}</strong></button></li>)}
      </ul>
      <p className="app-search-count" role="status">{shown.length?t("apps.shown",{n:shown.length}):t("apps.noMatch",{q:q.trim()||category})}</p>
    </div>
    <ul className="app-grid apps-market-grid">
      {shown.map(c=>{
        const linked=c.connectionIds.map(id=>byId.get(id)).filter((a):a is AppEntry=>!!a);
        const state=known?c.capability.state:"temporarily_unavailable";
        const ready=linked.filter(a=>a.capability.state==="available");
        return <li key={c.id} data-catalog-id={c.id} className={`app-card apps-market-card is-${state}`}>
          <div className="app-card-head"><span className="app-card-icon app-badge" aria-hidden="true" style={{background:badgeColor(c.id)}}>{badgeLetters(c.name)}</span><div className="app-card-id"><h3 className="app-card-name">{c.name}</h3><span className="muted small">{c.category}</span></div></div>
          <CapabilityStateChip state={state}/>
          <p className="app-card-why">{c.description}</p>
          <p className="muted small">{t(`apps.market.method.${c.method}`)}</p>
          {linked.length>0&&<div className="apps-market-connections">
            <span className="muted small">{t("apps.market.accounts",{n:known?ready.length:"—",total:linked.length})}</span>
            {linked.map(a=><div key={a.id} className="apps-market-account"><button type="button" className="btn btn-small xf-btn-soft" onClick={()=>openApp(a.id)} aria-label={`${t("apps.open")} — ${a.name}`}>{a.name}<CapabilityStateChip state={known?a.capability.state:"temporarily_unavailable"}/></button>
              <span className="muted small">{t("ownerUI.authorized")}: {known?agentsUsing(a).n:"—"}/{a.agents.length}</span></div>)}
          </div>}
          <button type="button" className="btn btn-small btn-primary" disabled={!known||!c.capability.action} aria-label={`${linked.length?t("apps.manageApp"):t("apps.market.configure")} — ${c.name}`}
            onClick={()=>{if(known&&c.capability.action)runCapabilityAction(c.capability.action,reload);}}>{linked.length?t("apps.manageApp"):t("apps.market.configure")}</button>
        </li>;
      })}
    </ul>
  </section>;
}

/** A connected app: its icon, name, state, account; how many agents may use it, with their companions; « Ouvrir ». */
function AppCard({ app, index }: { app: AppEntry; index: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const use = agentsUsing(app);
  const who = app.accounts.map((a) => a.identity || a.label).filter(Boolean).slice(0, 2).join(" · ");
  const name = appName(app, t).split(" — ")[0];
  const users = app.agents.filter((x) => x.allowed);
  return (
    <li className={`app-card xf-app-card is-${app.capability.state}`} style={{ "--i": index + 5 } as CSSProperties}>
      <div className="app-card-head">
        <span className="app-card-icon" aria-hidden="true"><Icon name={appIcon(app) as IconName} size={22} /></span>
        <div className="app-card-id">
          <span className="xf-app-title"><h3 className="app-card-name">{name}</h3><CapabilityStateChip state={app.capability.state} /></span>
          {who && <p className="app-card-who truncate">{who}</p>}
        </div>
      </div>
      {use.total > 0 && <p className="app-card-line"><Icon name="user" size={14} /><span>{t("xf.apps.agentsCan", { n: use.n, total: use.total })}</span></p>}
      {users.length > 0 && (
        // No name is written beside these avatars: each one says « <name>, <state> » (not `named`), in a labelled group.
        <span className="xf-app-agents owner-app-avatars" role="group" aria-label={t("ownerUI.authorized")}>
          {users.slice(0, 4).map((u) => bots[u.botId] ? <BotAvatar key={u.botId} bot={bots[u.botId]} size={26} /> : null)}
          {users.length > 4 && <span className="xf-app-more">+{users.length - 4}</span>}
        </span>
      )}
      {app.capability.state !== "available" && <p className="app-card-why xf-clamp">{capabilityReason(app.capability, t)}</p>}
      <button type="button" className="btn btn-small xf-btn-soft" onClick={() => openApp(app.id)}>{t("apps.open")}<Icon name="external" size={14} /><span className="sr-only"> — {name}</span></button>
    </li>
  );
}

const CATALOG_SHOWN = 3;

/** « À connecter »: the apps and channels not connected yet, each with its real connect flow. */
function CatalogSection({ entries, reload }: { entries: AppCatalogEntry[]; reload: () => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const active = !!q.trim() || !!cat;
  const matches = filterCatalog(entries, q, cat);
  const shown = all || active ? matches : matches.slice(0, CATALOG_SHOWN);
  const label = (k: string) => (k === "channels" ? t("apps.group.channels") : k === "native" ? t("apps.group.native") : k);
  return (
    <XCard id="apps-catalog" icon="plug" title={t("xf.apps.toConnect")} sub={t("apps.catalogLead")} index={7}>
      <div className="app-search">
        <input className="input" type="search" value={q} maxLength={80} aria-label={t("apps.search")} placeholder={t("apps.search")} onChange={(e) => setQ(e.target.value)} />
        <ul className="app-chips" aria-label={t("apps.filterBy")}>
          <li><button type="button" className={"owner-filter " + (cat === "" ? "is-active" : "")} aria-pressed={cat === ""} onClick={() => setCat("")}>{t("ownerUI.all")}</button></li>
          {categoriesOf(entries).map((g) => <li key={g.key}><button type="button" className={"owner-filter " + (cat === g.key ? "is-active" : "")} aria-pressed={cat === g.key} onClick={() => setCat(cat === g.key ? "" : g.key)}>{label(g.key)} <strong>{g.n}</strong></button></li>)}
        </ul>
        {active && <p className="app-search-count" role="status">{matches.length ? t("apps.shown", { n: matches.length }) : t("apps.noMatch", { q: q.trim() || label(cat) })}</p>}
      </div>
      <ul className="cap-list xf-cap-list">
        {shown.map((c) => {
          const name = c.kind === "telephony" ? t("cap.name.telephony") : c.id === "channel-email" ? t("cap.name.email") : c.name;
          return (
            <li key={c.id} className={`cap-row is-${c.capability.state}`}>
              <span className="cap-row-icon app-badge" aria-hidden="true" style={{ background: badgeColor(c.id) }}>{badgeLetters(name)}</span>
              <span className="cap-row-text">
                <span className="cap-row-title"><span className="cap-row-name">{name}</span><CapabilityStateChip state={c.capability.state} /></span>
                <span className="cap-row-reason">{c.description || capabilityReason({ ...c.capability, params: { ...c.capability.params, name } }, t)}</span>
              </span>
              {c.capability.action && <button type="button" className="btn btn-small xf-btn-soft" onClick={() => runCapabilityAction(c.capability.action!, reload)} aria-label={`${t("apps.connect")} — ${name}`}>{t("apps.connect")}</button>}
            </li>
          );
        })}
      </ul>
      {!active && entries.length > CATALOG_SHOWN && (
        <button type="button" className="xf-link" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t("xf.apps.fewer") : t("xf.apps.allToConnect", { n: entries.length })}<Icon name={all ? "chevronDown" : "chevronRight"} size={15} />
        </button>
      )}
    </XCard>
  );
}

const FILTERS = ["all", "available", "needs_setup", "not_allowed", "not_delivered", "not_supported", "temporarily_unavailable"] as const;
type OptFilter = (typeof FILTERS)[number];
const OPTIONS_SHOWN = 6;

/** « Ce que fait l'application »: the dossier's 142 rows (server projection), filtered by state, with their action. */
function OptionsSection({ options, failed, reload }: { options: Capability[]; failed: boolean; reload: () => void }) {
  const t = useT();
  const [filter, setFilter] = useState<OptFilter>("all");
  const [all, setAll] = useState(false);
  if (failed || !options.length) return (
    <XCard id="apps-options" icon="layers" title={t("xf.apps.whatItDoes")} index={8}>
      <div className="home-error"><ErrorNote>{t("cap.reason.loadFailed")}</ErrorNote><button type="button" className="btn btn-small" onClick={reload}>{t("cap.action.retry")}</button></div>
    </XCard>
  );
  const counts = countStates(options);
  const list = sortCapabilities(filter === "all" ? options : options.filter((c) => c.state === (filter as CapabilityState)));
  const shown = all ? list : list.slice(0, OPTIONS_SHOWN);
  return (
    <XCard id="apps-options" icon="layers" title={t("xf.apps.whatItDoes")} sub={tn("apps.optionsLead", OPTION_ROWS.length, { ready: counts.available })} index={8}>
      <div className="xf-filter-pills is-small" role="group" aria-label={t("xf.apps.filter")}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={filter === f ? "is-active" : ""} aria-pressed={filter === f} onClick={() => { setFilter(f); setAll(false); }}>
            {f === "all" ? t("missions.group.all") : t(`cap.state.${f}` as Key)}<span className="work-group-n">{f === "all" ? options.length : counts[f]}</span>
          </button>
        ))}
      </div>
      <ul className="option-list xf-option-list">
        {shown.map((c) => (
          <li key={c.id} className="option-row">
            <span className={`xf-opt-dot is-${c.state}`} aria-hidden="true"><Icon name={c.state === "available" ? "check" : c.state === "not_delivered" ? "clock" : c.state === "needs_setup" ? "alert" : "close"} size={14} /></span>
            <span className="option-name">{t(`opt.${c.id.slice(4)}` as Key)}{c.reason === "optPartial" && <span className="muted"> · {t("apps.partial")}</span>}</span>
            <span className="option-meta"><CapabilityStateChip state={c.state} /></span>
            {c.action && <button type="button" className="btn btn-small btn-ghost" onClick={() => runCapabilityAction(c.action!, () => undefined)}>{actionLabel(c, t)}</button>}
          </li>
        ))}
      </ul>
      {list.length > OPTIONS_SHOWN && (
        <button type="button" className="xf-link" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t("xf.apps.fewer") : t("xf.apps.fullCatalog", { n: list.length })}<Icon name={all ? "chevronDown" : "chevronRight"} size={15} />
        </button>
      )}
    </XCard>
  );
}
