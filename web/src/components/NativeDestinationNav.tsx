import { useStore } from "../store";
import { tn, useT } from "../i18n";
import { useAnnouncements } from "../lib/announcements";
import { CORE_DESTINATIONS, coreDestination, destinationLabel, type NativeView } from "../lib/nativeDestinations";
import { Icon, type IconName } from "./Icon";
import { InboxNavRow } from "./InboxView";
import { openApp, openSource, openAgent } from "../lib/workRoute";

/** A single navigation spine, on desktop, collapsed rail and mobile drawer. */
export function NativeDestinationNav({collapsed}:{collapsed:boolean}){
 const t=useT(),locale=useStore(s=>s.locale),view=useStore(s=>s.view);
 const report=useStore(s=>s.today),tasks=useStore(s=>s.tasks);
 const sentinel=useStore(s=>s.sentinel),author=useAnnouncements(s=>!!s.state?.canAuthor);
 const needs=report?.needs.length??0,waiting=tasks?.filter(x=>x.state==="needs_input").length??0;
 const critical=report?.needs.filter(n=>n.kind==="incident").length??0;
 const current=coreDestination(view);
 const go=(target:NativeView)=>{
  if(target==="apps")return openApp(null);
  if(target==="knowledge")return openSource(null);
  if(target==="agents")return openAgent(null);
  useStore.getState().setView(target);
 };
 function row(id:string,label:string,icon:IconName,target:NativeView,active:boolean,badge?:{n:number;label:string}){
  return <button key={id} type="button" className={`nav-row fin-dest-row ${active?"is-active":""}`} data-dest={id} aria-current={active?"page":undefined} aria-label={collapsed?label+(badge?.n?", "+badge.label:""):undefined} title={collapsed?label:undefined} onClick={()=>go(target)}>
    <span className="nav-row-icon"><Icon name={icon} size={19}/>{collapsed&&!!badge?.n&&<span className="dot dot-attention"/>}</span>
    {!collapsed&&<span className="nav-row-label">{label}</span>}
    {!collapsed&&!!badge?.n&&<span className="count-badge is-attention" aria-label={badge.label}>{badge.n}</span>}
  </button>;
 }
 return <div className="fin-dest-nav">
   {CORE_DESTINATIONS.map(d=>row(d.id,destinationLabel(locale,d.id),d.icon,d.view,current===d.id,d.id==="home"&&needs?{n:needs,label:tn("sidebar.todayNeeds",needs)}:d.id==="missions"&&waiting?{n:waiting,label:tn("sidebar.tasksWaiting",waiting)}:undefined))}
   {!collapsed&&<h2 className="sidebar-heading">{destinationLabel(locale,"production")}</h2>}
   {row("workflow",t("finStudio.auto"),"hook","workflow",view==="workflow")}
   {row("social","Social Studio","send","social",view==="social")}
   {row("design",t("design.home.title"),"layers","design",view==="design")}
   {row("developer",t("finStudio.dev"),"terminal","developer",view==="developer")}
   <div className="fin-dest-secondary" aria-label={t("sidebar.today")}>
     <InboxNavRow collapsed={collapsed}/>
     {sentinel&&row("surveillance",t("sidebar.surveillance"),"shield","surveillance",view==="surveillance",critical?{n:critical,label:t("sidebar.surveillanceCritical",{n:critical})}:undefined)}
     {author&&row("announcements",t("sidebar.announcements"),"send","announcements",view==="announcements")}
   </div>
 </div>;
}
