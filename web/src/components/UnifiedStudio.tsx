import { useT } from "../i18n";
import { useId, useState } from "react";
import { useStore } from "../store";
import { openChantiers } from "../lib/chantiers";
import { openBoard } from "../lib/workboard";
import { Icon, type IconName } from "./Icon";
import { IntelligenceCenter } from "./IntelligenceCenter";
import { Modal } from "./ui";
import { BotAvatar } from "./Avatar";
import { LibraryTab } from "./DetailsPanel";
import { studioAgents, studioAgent, studioTarget } from "../lib/studioNavigation";
import "./UnifiedStudio.css";


type Entry={id:string;title:string;description:string;icon:IconName;action:()=>void;disabled?:boolean};

/** Native navigation only: no parallel shell, fake data, provider calls or execution on mount. */
export function UnifiedStudio(){
 const accountId=useStore(s=>s.user?.id);
 return accountId?<StudioPanel key={accountId} accountId={accountId}/>:null;
}
function StudioPanel({accountId}:{accountId:string}){
 const heading=useId();
 const tr=useT(),t={title:tr("unifiedStudio.title"),intro:tr("unifiedStudio.intro"),agent:tr("unifiedStudio.agent"),none:tr("unifiedStudio.none"),open:tr("unifiedStudio.open"),chat:tr("unifiedStudio.chat"),chatDesc:tr("unifiedStudio.chatDesc"),missions:tr("unifiedStudio.missions"),missionsDesc:tr("unifiedStudio.missionsDesc"),dev:tr("unifiedStudio.dev"),devDesc:tr("unifiedStudio.devDesc"),creative:tr("unifiedStudio.creative"),creativeDesc:tr("unifiedStudio.creativeDesc"),avatar:tr("unifiedStudio.avatar"),avatarDesc:tr("unifiedStudio.avatarDesc"),auto:tr("unifiedStudio.auto"),autoDesc:tr("unifiedStudio.autoDesc"),flows:tr("unifiedStudio.flows"),flowsDesc:tr("unifiedStudio.flowsDesc"),files:tr("unifiedStudio.files"),filesDesc:tr("unifiedStudio.filesDesc"),docs:tr("unifiedStudio.docs"),docsDesc:tr("unifiedStudio.docsDesc"),computer:tr("unifiedStudio.computer"),computerDesc:tr("unifiedStudio.computerDesc"),apps:tr("unifiedStudio.apps"),appsDesc:tr("unifiedStudio.appsDesc"),intelligence:tr("unifiedStudio.intelligence"),intelligenceDesc:tr("unifiedStudio.intelligenceDesc"),today:tr("unifiedStudio.today"),todayDesc:tr("unifiedStudio.todayDesc"),create:tr("unifiedStudio.create"),limitations:tr("unifiedStudio.limitations"),pending:tr("unifiedStudio.pending")};
 const bots=useStore(s=>s.bots),selected=useStore(s=>s.selectedId);
 const operator=useStore(s=>s.serverOwner===true||s.hosted?.operator===true);
 const computer=useStore(s=>s.computer);
 const [chosen,setChosen]=useState("");
 const [intelligence,setIntelligence]=useState(false);
 const [libraryId,setLibraryId]=useState<string|null>(null);
 const own=studioAgents(bots);
 const bot=studioAgent(bots,chosen,selected);
 const current=()=>{const s=useStore.getState();return studioTarget(s.bots,bot?.id??null,accountId,s.user?.id??null);};
 const libraryBot=studioTarget(bots,libraryId,accountId,accountId);
 const withBot=(fn:(id:string)=>void)=>{const b=current();if(b)fn(b.id);};
 const chat=()=>withBot(id=>useStore.getState().selectBot(id));
 const files=()=>withBot(setLibraryId);
 const entries:Entry[]=[
  {id:"chat",title:t.chat,description:t.chatDesc,icon:"thread",action:chat,disabled:!bot},
  {id:"missions",title:t.missions,description:t.missionsDesc,icon:"target",action:()=>openChantiers({kind:"list"}),disabled:!bot},
  {id:"developer",title:t.dev,description:t.devDesc,icon:"terminal",action:()=>openBoard("board"),disabled:!bot},
  {id:"creative",title:t.creative,description:t.creativeDesc,icon:"play",action:()=>useStore.getState().openModal({kind:"videoStudio"}),disabled:!bot},
  {id:"avatar",title:t.avatar,description:t.avatarDesc,icon:"smile",action:()=>withBot(id=>useStore.getState().openBotSettings(id,"general")),disabled:!bot},
  {id:"automations",title:t.auto,description:t.autoDesc,icon:"clock",action:()=>openBoard("automations"),disabled:!bot},
  {id:"flows",title:t.flows,description:t.flowsDesc,icon:"tasks",action:()=>openBoard("flows"),disabled:!bot},
  {id:"files",title:t.files,description:t.filesDesc,icon:"folder",action:files,disabled:!bot},
  {id:"docs",title:t.docs,description:t.docsDesc,icon:"file",action:()=>useStore.getState().setView("docs")},
  {id:"computer",title:t.computer,description:t.computerDesc,icon:"monitor",action:()=>withBot(id=>useStore.getState().openViewer(id)),disabled:!bot||!computer||computer.kind==="none"},
  {id:"apps",title:t.apps,description:t.appsDesc,icon:"plug",action:()=>useStore.getState().openModal({kind:"connectors"})},
  {id:"report",title:t.today,description:t.todayDesc,icon:"chart",action:()=>useStore.getState().setView("today")},
 ];
 if(operator)entries.push({id:"intelligence",title:t.intelligence,description:t.intelligenceDesc,icon:"brain",action:()=>{const s=useStore.getState();if(s.serverOwner===true||s.hosted?.operator===true)setIntelligence(true);}});
 return <section className="unified-studio" aria-labelledby={heading}>
  <header className="us-head"><div><h2 id={heading}>{t.title}</h2><p>{t.intro}</p></div>
   {bot?<label className="us-agent"><BotAvatar bot={bot} size={36}/><span>{t.agent}<select className="input" value={bot.id} onChange={e=>setChosen(e.target.value)}>{own.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></span></label>:<button className="btn btn-small" type="button" onClick={()=>useStore.getState().openModal({kind:"createBot"})}>{t.create}</button>}
  </header>
  <div className="us-grid">{entries.map(e=><button type="button" key={e.id} data-studio-entry={e.id} className="us-entry" disabled={e.disabled} onClick={e.action}>
   <span className="us-icon"><Icon name={e.icon} size={21}/></span><span className="us-text"><strong>{e.title}</strong><span>{e.description}</span></span><Icon name="chevronRight" size={16}/>
  </button>)}</div>
  <details className="us-limit"><summary>{t.limitations}</summary><p>{t.pending}</p></details>
  {libraryBot&&<Modal title={t.files+" — "+libraryBot.name} onClose={()=>setLibraryId(null)} size="xl"><div className="modal-body"><LibraryTab key={libraryBot.id} bot={libraryBot}/></div></Modal>}
  {intelligence&&operator&&<Modal title={t.intelligence} onClose={()=>setIntelligence(false)} size="xl"><div className="modal-body"><IntelligenceCenter/></div></Modal>}
 </section>;
}
