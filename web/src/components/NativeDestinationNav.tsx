import { useStore } from "../store";
import { tn, t as tr } from "../i18n";
import { CORE_DESTINATIONS, coreDestination, destinationLabel, type NativeView } from "../lib/nativeDestinations";
import { Icon, type IconName } from "./Icon";
import { openApp, openSource, openAgent } from "../lib/workRoute";

/**
 * A single navigation spine, on desktop, collapsed rail and mobile drawer: the seven destinations of the owner's
 * Pixel Close mockups, then a « Production » group with the studios (Studio vidéo, Social, Automatisations, Design,
 * Developer): the owner asked to see every tool here, not one step away. À valider, Surveillance and Annonces stay
 * in the search (⌘K, CommandPalette.tsx), the Accueil tabs and the phone's « Plus » sheet.
 */
export function NativeDestinationNav({collapsed}:{collapsed:boolean}){
 const locale=useStore(s=>s.locale),view=useStore(s=>s.view);
 const report=useStore(s=>s.today),tasks=useStore(s=>s.tasks);
 const needs=report?.needs.length??0,waiting=tasks?.filter(x=>x.state==="needs_input").length??0;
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
    {!collapsed&&!!badge?.n&&<span className="count-badge is-attention" role="img" aria-label={badge.label}>{badge.n}</span>}
  </button>;
 }
 const canMakeVideo=useStore(st=>Object.values(st.bots).some(b=>b.kind==="agent"&&!b.access));
 // The studios. The video studio is a window (like « + » → Créer une vidéo), the others are native screens.
 const studios:{id:string;label:string;icon:IconName;view?:NativeView}[]=[
  {id:"video-studio",label:tr("studio.videoStudio"),icon:"play"},
  {id:"social",label:tr("dest.social"),icon:"send",view:"social"},
  {id:"workflow",label:tr("dest.workflows"),icon:"hook",view:"workflow"},
  {id:"design",label:tr("design.home.title"),icon:"layers",view:"design"},
  {id:"developer",label:tr("finStudio.dev"),icon:"terminal",view:"developer"},
 ];
 const tool=(e:(typeof studios)[number])=>{
  const active=!!e.view&&view===e.view,off=!e.view&&!canMakeVideo;
  return <button key={e.id} type="button" className={`nav-row fin-dest-row ${active?"is-active":""}`} data-tool={e.id} disabled={off} aria-current={active?"page":undefined} aria-label={collapsed?e.label:undefined} title={collapsed?e.label:undefined}
   onClick={()=>{if(e.view)go(e.view);else useStore.getState().openModal({kind:"videoStudio"});}}>
   <span className="nav-row-icon"><Icon name={e.icon} size={19}/></span>
   {!collapsed&&<span className="nav-row-label">{e.label}</span>}
  </button>;
 };
 return <div className="fin-dest-nav">
   {CORE_DESTINATIONS.map(d=>row(d.id,destinationLabel(locale,d.id),d.icon,d.view,current===d.id,d.id==="home"&&needs?{n:needs,label:tn("sidebar.todayNeeds",needs)}:d.id==="missions"&&waiting?{n:waiting,label:tn("sidebar.tasksWaiting",waiting)}:undefined))}
 {!collapsed&&<h2 className="sidebar-heading dest-group-heading">{destinationLabel(locale,"production")}</h2>}
   {studios.map(tool)}
 </div>;
}
