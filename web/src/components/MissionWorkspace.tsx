import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useStore } from "../store";
import { sideText, useLocale } from "../i18n";
import { ConfirmButton, ErrorNote } from "./ui";
const TEXT = {
  fr: { title: "Missions collaboratives", hint: "Échanges privés enregistrés. Les états des personnages concernent leur activité globale, pas uniquement cette mission.", empty: "Aucune mission collaborative.", choose: "Choisir une mission", open: "Ouverte", closed: "Clôturée", refresh: "Actualiser", loading: "Chargement…", more: "Échanges suivants", first: "Premiers échanges", noEntries: "Aucun échange enregistré.", running: "Au travail", waiting: "En attente", idle: "Au repos", queued: "En file", unknown: "Indisponible", progress: "Progression", finding: "Découverte", question: "Question", blocker: "Blocage", result: "Résultat", revoked: "Accès des agents suspendu (droits ou participants modifiés).", outside: "Information externe", remove: "Supprimer les échanges", confirm: "Confirmer la suppression (les tâches continuent)", stale: "Actualisation indisponible.", team: "Participants · Activité globale", tasks: "Tâches de la mission", source: "Voir le travail du personnage", queueState: "File réelle", planned: "Prévue", dispatching: "Distribution", accepted: "Rapport accepté", rejected: "Rapport refusé", uncertain: "À vérifier", pending: "En file", held: "Suspendue", deferred: "Différée", limited: "Quota atteint", done: "Tour terminé (pas une preuve de réussite)" },
  en: { title: "Collaborative missions", hint: "Stored private exchanges. Character states reflect their overall activity, not just this mission.", empty: "No collaborative missions.", choose: "Choose a mission", open: "Open", closed: "Closed", refresh: "Refresh", loading: "Loading…", more: "Next exchanges", first: "First exchanges", noEntries: "No recorded exchanges.", running: "Working", waiting: "Waiting", idle: "Idle", queued: "Queued", unknown: "Unavailable", progress: "Progress", finding: "Finding", question: "Question", blocker: "Blocker", result: "Result", revoked: "Agent access suspended (permissions or participants changed).", outside: "Outside information", remove: "Delete exchanges", confirm: "Confirm deletion (tasks continue)", stale: "Refresh unavailable.", team: "Participants · Overall activity", tasks: "Mission tasks", source: "See character work", queueState: "Actual queue", planned: "Planned", dispatching: "Dispatching", accepted: "Report accepted", rejected: "Report rejected", uncertain: "Needs review", pending: "Queued", held: "Paused", deferred: "Deferred", limited: "Quota reached", done: "Turn ended (not proof of success)" },
};
type Summary={id:string;title:string;lead:string;created:number;closed:number|null};
type Entry={seq:number;author:string;kind:"progress"|"finding"|"question"|"blocker"|"result";text:string;tainted:number;created:number};
type Task={id:string;bot:string;state:string;queueStatus:string|null;dependsOn:string[]};
type Detail={id:string;title:string;closed:number|null;participants:{bot:string;generation:number}[];entries:Entry[];next:number;hasMore:boolean;agentAccess:boolean;plan:{exists:boolean;tasks:Task[]};sources:{task:string;bot:string;seq:number}[]};
export function MissionWorkspace(){const account=useStore(s=>s.user?.id);return account?<Workspace key={account} account={account}/>:null;}
function Workspace({account}:{account:string}){
 const locale=useLocale(),w=sideText("mission",TEXT,locale);
 const bots=useStore(s=>s.bots),live=useStore(s=>s.live);
 const [list,setList]=useState<Summary[]|null>(null),[selected,select]=useState(""),[detail,setDetail]=useState<Detail|null>(null),[error,setError]=useState<string|null>(null),[detailError,setDetailError]=useState(false),[revision,refresh]=useState(0),[after,setAfter]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
  const load=async()=>{try{const r=await api<{boards:Summary[]}>("GET","/mission-boards",undefined,controller.signal,account);if(controller.signal.aborted)return;if(!Array.isArray(r?.boards)||!r.boards.every(b=>b&&typeof b.id==="string"&&typeof b.title==="string"))throw new Error(w.stale);const boards=r.boards;setList(boards);select(old=>boards.some(b=>b.id===old)?old:boards[0]?.id??"");setError(null);}
   catch(e){if(!controller.signal.aborted){setList(null);setError(errText(e));}}
   finally{if(!controller.signal.aborted)timer=setTimeout(load,5000);}};
  void load();return()=>{controller.abort();clearTimeout(timer);};
 },[account,revision]);
 useEffect(()=>{
  setDetail(null);setDetailError(false);if(!selected)return;
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
  const load=async()=>{try{const r=await api<Detail>("GET","/mission-boards/"+enc(selected)+"?after="+after,undefined,controller.signal,account);if(!controller.signal.aborted){setDetail(r);setDetailError(false);}}
   catch{if(!controller.signal.aborted){setDetail(null);setDetailError(true);}}
   finally{if(!controller.signal.aborted)timer=setTimeout(load,5000);}};
  void load();return()=>{controller.abort();clearTimeout(timer);};
 },[account,selected,after,revision]);
 const remove=async()=>{if(!selected)return;try{await api("DELETE","/mission-boards/"+enc(selected),undefined,undefined,account);setDetail(null);select("");setAfter(0);refresh(x=>x+1);}catch(e){setError(errText(e));}};
 const shown=detail?.id===selected?detail:null;
 const openSource=(botId:string,seq:number)=>{const s=useStore.getState();if(s.user?.id!==account||!s.bots[botId])return;s.closeAppSettings();s.jumpTo(botId,seq);if(useStore.getState().selectedId===botId)useStore.getState().openThreadPanel(botId,seq);};
 const label=(state:string)=>Object.hasOwn(w,state)?w[state as keyof typeof w]:state;
 return <section className="care-section" aria-labelledby="mission-heading">
  <h3 className="pane-heading" id="mission-heading">{w.title}</h3><p className="muted small">{w.hint}</p>
  <div className="care-row"><button type="button" className="btn btn-small" onClick={()=>refresh(x=>x+1)}>{w.refresh}</button>
  {!!list?.length&&<label className="care-label">{w.choose}<select className="input care-select" value={selected} onChange={e=>{select(e.target.value);setAfter(0);}}>{list.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select></label>}</div>
  <ErrorNote>{error}</ErrorNote>
  {list===null&&!error?<p role="status">{w.loading}</p>:list?.length===0?<p className="care-empty">{w.empty}</p>:null}
  {selected&&!shown&&<p role="status">{detailError?w.stale:w.loading}</p>}
  {shown&&<div className="care-block">
   <div className="care-doc-head"><strong className="care-doc-title">{shown.title}</strong><span className="care-tag">{shown.closed===null?w.open:w.closed}</span></div>
   {!shown.agentAccess&&<p className="muted small">{w.revoked}</p>}
   <h4 className="care-sub">{w.team}</h4>
   <ul className="care-docs">{shown.participants.map(p=>{const bot=bots[p.bot],l=live[p.bot];const working=!!(l?.running||l?.tasks?.some(t=>t.running)),waiting=!!(l?.awaiting||l?.tasks?.some(t=>t.awaiting));return <li key={p.bot} className="care-doc"><div className="care-doc-head"><strong className="care-doc-title">{bot?.name??w.unknown}</strong><div className="care-row">{working&&<span className="care-tag is-act">{w.running}</span>}{waiting&&<span className="care-tag is-ask">{w.waiting}</span>}{!!l?.queued&&<span className="care-tag">{w.queued}: {l.queued}</span>}{!working&&!waiting&&!l?.queued&&<span className="care-tag">{bot?w.idle:w.unknown}</span>}</div></div></li>;})}</ul>
   {shown.plan.exists&&<><h4 className="care-sub">{w.tasks}</h4><ul className="care-docs">{shown.plan.tasks.map(task=>{const source=shown.sources.find(s=>s.task===task.id&&s.bot===task.bot);return <li key={task.id} className="care-doc"><div className="care-doc-head"><strong className="care-doc-title">{task.id} · {bots[task.bot]?.name??w.unknown}</strong><span className="care-tag">{label(task.state)}</span></div><p className="muted small">{w.queueState}: {task.queueStatus?label(task.queueStatus):"—"}</p>{task.dependsOn.length>0&&<p className="muted small">← {task.dependsOn.join(", ")}</p>}{source&&<button type="button" className="btn btn-small" onClick={()=>openSource(source.bot,source.seq)}>{w.source}</button>}</li>;})}</ul></>}
   {shown.entries.length===0?<p className="muted small">{w.noEntries}</p>:<ol className="care-docs">{shown.entries.map(e=><li className="care-doc" key={e.seq}><div className="care-doc-head"><strong>{bots[e.author]?.name??w.unknown}</strong><span className="care-tag">{w[e.kind]??e.kind}</span></div><p className="care-doc-body">{e.text}</p><small className="muted">{new Date(e.created).toLocaleString(locale)}{e.tainted?" · "+w.outside:""}</small></li>)}</ol>}
   {shown.hasMore&&<button type="button" className="btn btn-small" onClick={()=>setAfter(shown.next)}>{w.more}</button>}
   {after>0&&<button type="button" className="btn btn-small" onClick={()=>setAfter(0)}>{w.first}</button>}
   <ConfirmButton label={w.remove} confirmLabel={w.confirm} onConfirm={remove}/>
  </div>}
 </section>;
}
