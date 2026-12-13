import {useEffect,useState} from "react";
import {api} from "../api";
import {parsePrimaryBriefs,type BriefCard} from "../lib/primaryBriefs";
import "./BotCare.css";
import {useStore} from "../store";
import {sideText,useLocale} from "../i18n";
const TEXT = {
 fr: { title: "L'essentiel de ton équipe", finding: "Découvertes", question: "Questions", blocker: "Blocages", result: "Résultats", open: "Consulter les missions et les travaux", manual: "Synthèse manuelle", enabled: "Synthèse automatique", queued: "Synthèse en file", unknown: "État de livraison à vérifier", ended: "Tour de synthèse terminé", active: "Synthèse en cours", held: "Synthèse en attente", stale: "Rapports indisponibles", loaded: "Rapport chargé", unread: "Tour terminé, rapport non chargé", source: "Voir le travail" },
 en: { title: "Team highlights", finding: "Findings", question: "Questions", blocker: "Blockers", result: "Results", open: "Inspect missions and work", manual: "Manual briefing", enabled: "Automatic briefing", queued: "Briefing queued", unknown: "Delivery needs review", ended: "Briefing turn ended", active: "Briefing running", held: "Briefing waiting", stale: "Reports unavailable", loaded: "Report loaded", unread: "Turn ended, report not loaded", source: "Inspect work" },
};
type Card=BriefCard;
export function PrimaryMissionBriefs({botId}:{botId:string}){
 const roster=useStore(s=>s.bots);const account=useStore(s=>s.user?.id),w=sideText("missionbrief",TEXT,useLocale());
 const [data,setData]=useState<{account:string;bot:string;cards:Card[];available:boolean}|null>(null),[error,setError]=useState(false);
 useEffect(()=>{setData(null);setError(false);if(!account)return;const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
  const load=async()=>{try{const raw=await api<unknown>("GET","/mission-briefs",undefined,controller.signal,account);const r=parsePrimaryBriefs(raw);if(!controller.signal.aborted){setData(r?{...r,account,bot:botId}:null);setError(false);}}catch{if(!controller.signal.aborted){setData(null);setError(true);}}finally{if(!controller.signal.aborted)timer=setTimeout(load,15000);}};
  void load();return()=>{controller.abort();clearTimeout(timer);};
 },[account,botId]);
 if(error)return null; // Optional summaries must never prevent access to the primary conversation.
 if(!data||data.account!==account||data.bot!==botId||!data.cards.some(c=>c.counts.length))return null;
 const state=(c:Card)=>c.batchState==="uncertain"||c.batchState==="claimed"||c.queueStatus==="unknown"?w.unknown:c.queueStatus==="done"?(c.loadedAt===undefined?w.ended:c.loadedAt===null?w.unread:w.loaded):c.queueStatus==="running"?w.active:c.queueStatus==="pending"?w.queued:c.queueStatus?w.held:c.enabled&&data.available?w.enabled:w.manual;
 return <section className="care-block" aria-label={w.title}><strong>{w.title}</strong><ul className="care-docs">{data.cards.filter(c=>c.counts.length).map(c=><li key={c.id} className="care-doc"><div className="care-doc-head"><strong className="care-doc-title">{c.title}</strong><span className="care-tag">{state(c)}</span></div><div className="care-row">{c.counts.map(n=><span className="care-tag" key={n.kind}>{w[n.kind]}: {n.n}</span>)}</div>{!!c.sources?.length&&<div className="care-row">{c.sources.filter(s=>roster[s.bot]&&!roster[s.bot].access&&roster[s.bot].generation===s.generation).map(s=><button type="button" className="btn btn-small" key={s.task} onClick={()=>{const st=useStore.getState(),b=st.bots[s.bot];if(st.user?.id!==account||!b||b.access||b.generation!==s.generation)return;st.jumpTo(s.bot,s.seq);if(useStore.getState().selectedId===s.bot)useStore.getState().openThreadPanel(s.bot,s.seq);}}>{w.source} · {roster[s.bot].name}</button>)}</div>}</li>)}</ul><button type="button" className="btn btn-small" onClick={()=>{if(useStore.getState().user?.id===account)useStore.getState().openAppSettings("team");}}>{w.open}</button></section>;
}
