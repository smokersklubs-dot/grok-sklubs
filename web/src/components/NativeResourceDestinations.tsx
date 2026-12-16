import { useStore } from "../store";
import { useT } from "../i18n";
import { destinationLabel } from "../lib/nativeDestinations";
import { openBoard } from "../lib/workboard";
import { MemorySettingsSection } from "./RulesAndNudges";
import { HistoryRetention } from "./HistoryRetention";
import { ConnectorsSection } from "./AppSettings";
import { IconButton } from "./ui";
import { Icon } from "./Icon";
export function KnowledgeDestination(){
 const t=useT(),locale=useStore(s=>s.locale);
 return <section className="main tasks-view fin-resource-view" aria-labelledby="knowledge-destination-title">
  <header className="tasks-head"><IconButton icon="menu" label={t("common.openMenu")} className="only-mobile" onClick={()=>useStore.getState().setMobileNav(true)}/><h1 id="knowledge-destination-title">{destinationLabel(locale,"knowledge")}</h1></header>
  <div className="tasks-body">
   <div className="fin-dest-actions">
    <button className="btn" type="button" onClick={()=>openBoard("team")}><Icon name="users" size={17}/>{t("board.tab.team")}</button>
    <button className="btn" type="button" onClick={()=>useStore.getState().setView("docs")}><Icon name="file" size={17}/>{t("livedoc.title")}</button>
   </div>
   <div className="settings-pane fin-resource-card"><MemorySettingsSection/><HistoryRetention/></div>
  </div>
 </section>;
}
export function AppsDestination(){
 const t=useT(),locale=useStore(s=>s.locale);
 return <section className="main tasks-view fin-resource-view" aria-labelledby="apps-destination-title">
  <header className="tasks-head"><IconButton icon="menu" label={t("common.openMenu")} className="only-mobile" onClick={()=>useStore.getState().setMobileNav(true)}/><h1 id="apps-destination-title">{destinationLabel(locale,"apps")}</h1></header>
  <div className="tasks-body"><div className="settings-pane fin-resource-card"><ConnectorsSection/></div></div>
 </section>;
}
