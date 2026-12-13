import { useState } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import { studioAgent, studioAgents, studioTarget } from "../lib/studioNavigation";
import { openBoard } from "../lib/workboard";
import { BotAvatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { IconButton } from "./ui";
import { LibraryTab } from "./DetailsPanel";
import { NativeTerminalPanel } from "./NativeTerminalPanel";
import "./DeveloperStudio.css";

/** FIN03 presentation only: existing owner-scoped tools, no engine or automatic execution. */
export function DeveloperStudio(){
 const account=useStore(s=>s.user?.id);
 return account?<DeveloperRoom key={account} account={account}/>:null;
}
function DeveloperRoom({account}:{account:string}){
 const t=useT(),bots=useStore(s=>s.bots),selected=useStore(s=>s.selectedId),computer=useStore(s=>s.computer);
 const [chosen,setChosen]=useState("");
 const [panel,setPanel]=useState<"terminal"|"files"|null>(null);
 const bot=studioAgent(bots,chosen,selected),own=studioAgents(bots);
 const target=()=>{const s=useStore.getState();return studioTarget(s.bots,bot?.id??null,account,s.user?.id??null);};
 const withBot=(fn:(id:string)=>void)=>{const b=target();if(b)fn(b.id);};
 const action=(fn:()=>void)=>{if(useStore.getState().user?.id===account)fn();};
 const tiles:{id:string;title:string;description?:string;icon:IconName;run:()=>void;disabled?:boolean;active?:boolean}[]=[
  {id:"terminal",title:t("terminal.title"),icon:"terminal",run:()=>withBot(()=>setPanel("terminal")),disabled:!bot,active:panel==="terminal"},
  {id:"files",title:t("finStudio.files"),description:t("finStudio.filesDesc"),icon:"folder",run:()=>withBot(()=>setPanel("files")),disabled:!bot,active:panel==="files"},
  {id:"board",title:t("board.title"),description:t("board.strip"),icon:"tasks",run:()=>openBoard("board")},
  {id:"computer",title:t("finStudio.computer"),description:t("finStudio.computerDesc"),icon:"monitor",run:()=>withBot(id=>useStore.getState().openViewer(id)),disabled:!bot||!computer||computer.kind==="none"},
  {id:"chat",title:t("finStudio.chat"),description:t("finStudio.chatDesc"),icon:"thread",run:()=>withBot(id=>useStore.getState().selectBot(id)),disabled:!bot},
  {id:"apps",title:t("finStudio.apps"),description:t("finStudio.appsDesc"),icon:"plug",run:()=>useStore.getState().openModal({kind:"connectors"})},
 ];
 return <section className="main dev-native-shell" aria-label={t("finStudio.dev")}>
  <header className="dev-hero">
   <div className="only-mobile"><IconButton icon="menu" label={t("common.openMenu")} onClick={()=>useStore.getState().setMobileNav(true)}/></div>
   <div className="dev-hero-content"><img src="/xfield/icons/web-96.webp" width={56} height={56} alt=""/><div><h1>{t("finStudio.dev")}</h1><p>{t("finStudio.devDesc")}</p></div></div>
   {bot?<label className="dev-agent"><BotAvatar bot={bot} size={36}/><span>{t("finStudio.agent")}<select className="input" value={bot.id} onChange={e=>{setChosen(e.target.value);setPanel(null);}}>{own.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></span></label>:<div><p>{t("finStudio.none")}</p><button className="btn btn-small" type="button" onClick={()=>action(()=>useStore.getState().openModal({kind:"createBot"}))}>{t("finStudio.create")}</button></div>}
  </header>
  <div className="dev-content">
   <div className="dev-grid">{tiles.map(x=><button type="button" key={x.id} className="btn dev-entry" disabled={x.disabled} aria-pressed={x.active} onClick={()=>action(x.run)}><span className="dev-icon"><Icon name={x.icon} size={22}/></span><span className="dev-entry-copy"><strong>{x.title}</strong>{x.description&&<small>{x.description}</small>}</span><Icon name="chevronRight" size={16}/></button>)}</div>
   {bot&&panel&&<section key={bot.id+":"+panel} className="dev-tool-surface"><header><h2>{panel==="terminal"?t("terminal.title"):t("finStudio.files")}</h2><IconButton icon="close" label={t("common.close")} onClick={()=>setPanel(null)}/></header>
    {panel==="terminal"?<NativeTerminalPanel botId={bot.id} showUnavailable/>:<LibraryTab bot={bot}/>}
   </section>}
  </div>
 </section>;
}
