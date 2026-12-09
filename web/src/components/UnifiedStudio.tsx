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

const COPY={
 fr:{title:"SKLUBOT Studio",intro:"Un espace de travail, tes agents et leurs outils.",agent:"Agent de travail",none:"Aucun agent disponible",open:"Ouvrir",chat:"Conversation",chatDesc:"Échanger avec l’agent sélectionné.",missions:"Missions",missionsDesc:"Plans, dépendances et contrôles qualité.",dev:"Developer Studio",devDesc:"Tableau de travail, code et livraisons.",creative:"Creative Studio",creativeDesc:"Montage et production vidéo.",avatar:"Apparence",avatarDesc:"Personnaliser le compagnon de l’agent.",auto:"Automatisations",autoDesc:"Déclencheurs et flux natifs.",flows:"Flux de travail",flowsDesc:"Configurer les procédures de l’équipe.",files:"Fichiers",filesDesc:"Bibliothèque de l’agent sélectionné.",docs:"Documents",docsDesc:"Édition collaborative de documents.",computer:"Ordinateur",computerDesc:"Ouvrir le poste de travail autorisé.",apps:"Applications",appsDesc:"Gérer les connexions existantes.",intelligence:"Intelligence centrale",intelligenceDesc:"État de l’orchestrateur et évaluations.",today:"Rapport d’activité",todayDesc:"Travaux et décisions du jour.",create:"Créer un agent",limitations:"Raccordements en cours",pending:"n8n et Postiz dédiés, avatars GLB complets et Resource Guardian distribué ne sont pas déclarés opérationnels par ce panneau."},
 en:{title:"SKLUBOT Studio",intro:"One workspace, your agents and their tools.",agent:"Working agent",none:"No available agent",open:"Open",chat:"Conversation",chatDesc:"Talk to the selected agent.",missions:"Projects",missionsDesc:"Plans, dependencies and quality checks.",dev:"Developer Studio",devDesc:"Work board, code and deliveries.",creative:"Creative Studio",creativeDesc:"Video editing and production.",avatar:"Appearance",avatarDesc:"Customize the agent’s companion.",auto:"Automations",autoDesc:"Native triggers and automation.",flows:"Workflows",flowsDesc:"Configure team procedures.",files:"Files",filesDesc:"Selected agent’s file library.",docs:"Documents",docsDesc:"Collaborative document editing.",computer:"Computer",computerDesc:"Open the authorized workstation.",apps:"Applications",appsDesc:"Manage existing connections.",intelligence:"Central intelligence",intelligenceDesc:"Orchestrator status and evaluations.",today:"Activity report",todayDesc:"Today’s work and decisions.",create:"Create an agent",limitations:"Integrations in progress",pending:"Dedicated n8n and Postiz integration, full GLB avatars and distributed Resource Guardian are not claimed operational by this panel."}
};
type Entry={id:string;title:string;description:string;icon:IconName;action:()=>void;disabled?:boolean};

/** Native navigation only: no parallel shell, fake data, provider calls or execution on mount. */
export function UnifiedStudio(){
 const accountId=useStore(s=>s.user?.id);
 return accountId?<StudioPanel key={accountId} accountId={accountId}/>:null;
}
function StudioPanel({accountId}:{accountId:string}){
 const heading=useId();
 const locale=useStore(s=>s.locale),t=locale==="fr"?COPY.fr:COPY.en;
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
