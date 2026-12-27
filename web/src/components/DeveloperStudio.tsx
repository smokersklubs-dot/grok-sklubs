import { useEffect, useState } from "react";
import { api, enc } from "../api";
import { useLocale,useT, type Key } from "../i18n";
import { staticPreviewWords } from "../../../server/src/clientshared/developerpreview";
import { DeveloperStaticPreviewPanel } from "./DeveloperStaticPreviewPanel";
import { useStore } from "../store";
import { studioAgent, studioAgents, studioTarget } from "../lib/studioNavigation";
import { shownOffers } from "../lib/serverOffers";
import { openBoard } from "../lib/workboard";
import { openCreation } from "../lib/workRoute";
import { BotAvatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { IconButton } from "./ui";
import { LibraryTab } from "./DetailsPanel";
import { NativeTerminalPanel } from "./NativeTerminalPanel";
import { BotWorktrees } from "./BotWorktrees";
import { BotSshComputers } from "./BotSshComputers";
import { asDeveloperStatus, ExportPanel, JournalPanel, StarterPanel, StudioLimits, type DeveloperStatus } from "./DeveloperStudioPanels";
import "./DeveloperStudio.css";

type Panel = "preview" | "new" | "files" | "export" | "journal" | "terminal" | "worktrees" | "ssh";
const PANEL_TITLE: Record<Exclude<Panel,"preview">, Key> = {
  new: "devStudio.new", files: "finStudio.files", export: "devStudio.export", journal: "devStudio.journal",
  terminal: "terminal.title", worktrees: "botwt.title", ssh: "botssh.title",
};

/**
 * Developer Studio (docs/cleanroom/16-bolt-developer-studio.md): one place for the existing owner-scoped engines —
 * starter projects opened in the Atelier (preview, code, versions, ZIP, publication), the agent's files and text
 * editor, a folder as ZIP, the command journal, the opt-in terminal, worktrees, SSH computers, the work board
 * (git delivery with approval), the computer screen, the conversation (model per request) and the connections. No
 * second engine and nothing runs by itself; every action is the owner's, revalidated at the click. Anything off shows
 * its reason (server GET /bots/:id/developer) and what to use instead.
 */
export function DeveloperStudio(){
 const account=useStore(s=>s.user?.id);
 return account?<DeveloperRoom key={account} account={account}/>:null;
}
function DeveloperRoom({account}:{account:string}){
 const words=staticPreviewWords(useLocale());
 const t=useT(),bots=useStore(s=>s.bots),selected=useStore(s=>s.selectedId),computer=useStore(s=>s.computer);
 const [chosen,setChosen]=useState("");
 const [panel,setPanel]=useState<Panel|null>(null);
 const [status,setStatus]=useState<DeveloperStatus|null>(null);
 const bot=studioAgent(bots,chosen,selected),own=studioAgents(bots);
 const botId=bot?.id??null;
 useEffect(()=>{
  setStatus(null);
  if(!botId)return;
  const ctl=new AbortController();
  api<unknown>("GET",`/bots/${enc(botId)}/developer`,undefined,ctl.signal,account).then(s=>{if(!ctl.signal.aborted)setStatus(asDeveloperStatus(s));},()=>undefined);
  return ()=>ctl.abort();
 },[botId,account]);
 const target=()=>{const s=useStore.getState();return studioTarget(s.bots,bot?.id??null,account,s.user?.id??null);};
 const withBot=(fn:(id:string)=>void)=>{const b=target();if(b)fn(b.id);};
 const action=(fn:()=>void)=>{if(useStore.getState().user?.id===account)fn();};
 const open=(p:Panel)=>()=>withBot(()=>setPanel(p));
 const noComputer=!computer||computer.kind==="none";
 const needBot=(d?:string)=>bot?d:t("devStudio.noAgent");
 const offers=shownOffers(status); // worktrees and SSH: only where this server can do them
 const terminalOff=status&&!status.terminal.on&&status.terminal.off?t(`terminal.off.${status.terminal.off}` as Key):undefined;
 const tiles:{id:string;title:string;description?:string;icon:IconName;run:()=>void;disabled?:boolean;active?:boolean}[]=[
  ...(status?.staticPreview?.on===true&&status.staticPreview.mode==="static-snapshot"?[{id:"preview",title:words.title,description:words.hint,icon:"eye" as const,run:open("preview"),disabled:!bot,active:panel==="preview"}]:[]),
  {id:"new",title:t("devStudio.new"),description:needBot(t("devStudio.newDesc")),icon:"sparkle",run:open("new"),disabled:!bot,active:panel==="new"},
  {id:"projects",title:t("devStudio.projects"),description:t("devStudio.projectsDesc"),icon:"layers",run:()=>openCreation(null)},
  {id:"files",title:t("finStudio.files"),description:needBot(t("finStudio.filesDesc")),icon:"folder",run:open("files"),disabled:!bot,active:panel==="files"},
  {id:"export",title:t("devStudio.export"),description:needBot(t("devStudio.exportDesc")),icon:"download",run:open("export"),disabled:!bot,active:panel==="export"},
  {id:"journal",title:t("devStudio.journal"),description:needBot(t("devStudio.journalDesc")),icon:"history",run:open("journal"),disabled:!bot,active:panel==="journal"},
  {id:"terminal",title:t("terminal.title"),description:needBot(terminalOff),icon:"terminal",run:open("terminal"),disabled:!bot,active:panel==="terminal"},
  ...(offers.worktrees?[{id:"worktrees",title:t("botwt.title"),description:needBot(t("devStudio.worktreesDesc")),icon:"wrench" as const,run:open("worktrees"),disabled:!bot,active:panel==="worktrees"}]:[]),
  ...(offers.ssh!=="off"?[{id:"ssh",title:t("botssh.title"),description:needBot(t(offers.ssh==="on"?"devStudio.sshDesc":"botssh.off")),icon:"key" as const,run:open("ssh"),disabled:!bot,active:panel==="ssh"}]:[]),
  {id:"board",title:t("board.title"),description:t(status?.independentWorkspace===true?"board.pr.workspace.prepare":"board.strip"),icon:"tasks",run:()=>openBoard("board")},
  {id:"computer",title:t("finStudio.computer"),description:!bot?t("devStudio.noAgent"):noComputer?t("devStudio.noComputer"):t("finStudio.computerDesc"),icon:"monitor",run:()=>withBot(id=>useStore.getState().openViewer(id)),disabled:!bot||noComputer},
  {id:"chat",title:t("finStudio.chat"),description:needBot(t("finStudio.chatDesc")),icon:"thread",run:()=>withBot(id=>useStore.getState().selectBot(id)),disabled:!bot},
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
   {bot&&panel&&<section key={bot.id+":"+panel} className="dev-tool-surface"><header><h2>{panel==="preview"?words.title:t(PANEL_TITLE[panel])}</h2><IconButton icon="close" label={t("common.close")} onClick={()=>setPanel(null)}/></header>
    {panel==="preview"?<DeveloperStaticPreviewPanel botId={bot.id} account={account}/>:panel==="terminal"?<NativeTerminalPanel botId={bot.id} showUnavailable/>
     :panel==="files"?<LibraryTab bot={bot}/>
     :panel==="new"?<StarterPanel botId={bot.id} account={account}/>
     :panel==="export"?<ExportPanel botId={bot.id} status={status}/>
     :panel==="journal"?<JournalPanel botId={bot.id}/>
     :panel==="worktrees"?<BotWorktrees bot={bot}/>
     :<BotSshComputers bot={bot} removeOnly={offers.ssh!=="on"}/>}
   </section>}
   <StudioLimits status={status}/>
  </div>
 </section>;
}
