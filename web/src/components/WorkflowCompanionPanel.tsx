import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useStore } from "../store";
import { useLocale } from "../i18n";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import type { Bot } from "../types";
import { newUuid } from "../lib/uuid";
import { applyCompanionProposal, parseCompanionProposal, sameCompanionBase, type WorkflowCompanionProposal } from "../../../server/src/workflow-companion-proposal.ts";
import type { WorkflowDraft } from "../../../server/src/workflow-draft.ts";
import "./WorkflowCompanionPanel.css";
type Receipt={requestId:string;draftId:string;revision:number;botId:string;proposal:WorkflowCompanionProposal;externalExecution:false;persisted:false};
type Exchange={role:"user"|"companion";text:string};
import { workflowCompanionText } from "../lib/workflowCompanionText";
export function WorkflowCompanionPanel({accountId,bots,draft,revision,dirty,busy,onClose,onPreview,onApply}:{accountId:string;bots:Bot[];draft:WorkflowDraft;revision:number;dirty:boolean;busy:boolean;onClose:()=>void;onPreview:(candidate:WorkflowDraft|null)=>void;onApply:(base:WorkflowDraft,candidate:WorkflowDraft)=>boolean}){
  const [toggle,title,placeholder,propose,stop,close,notice,consentLabel,apply,reject,saveFirst,unavailable,stopped,stale,working,changes,noBot,unconfigured,,revLabel]=workflowCompanionText(useLocale());
  const [botId,setBotId]=useState(bots[0]?.id??"");const bot=bots.find(b=>b.id===botId)||bots[0];
  const [text,setText]=useState("");const [consent,setConsent]=useState(false);const [chat,setChat]=useState<Exchange[]>([]);const [pending,setPending]=useState(false);const [error,setError]=useState("");const [proposal,setProposal]=useState<{receipt:Receipt;base:WorkflowDraft;candidate:WorkflowDraft}|null>(null);
  const latest=useRef({draft,revision,dirty,busy});latest.current={draft,revision,dirty,busy};
  const job=useRef<{requestId:string;controller:AbortController;draftId:string}|null>(null);
  const previewRef=useRef(onPreview);previewRef.current=onPreview;
  const messagesRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{const el=messagesRef.current;if(el)el.scrollTop=el.scrollHeight;},[chat,pending]);
  const cancel=()=>{
    const active=job.current;if(!active)return;
    job.current=null;active.controller.abort();setPending(false);
    void api("DELETE","/workflow-drafts/"+encodeURIComponent(active.draftId)+"/companion-proposal/"+active.requestId,undefined,undefined,accountId).catch(()=>{});
  };
  useEffect(()=>()=>{const active=job.current;if(active){job.current=null;active.controller.abort();void api("DELETE","/workflow-drafts/"+encodeURIComponent(active.draftId)+"/companion-proposal/"+active.requestId,undefined,undefined,accountId).catch(()=>{});}previewRef.current(null);},[accountId,draft.id]);
  useEffect(()=>{if(proposal&&(dirty||revision!==proposal.receipt.revision||!sameCompanionBase(draft,proposal.base))){setProposal(null);onPreview(null);setError(stale);}},[draft,revision,dirty,proposal]);
  const send=async()=>{
    if(!bot||!consent||!text.trim()||dirty||busy||job.current||proposal)return;
    const base=structuredClone(draft),expectedRevision=revision,requestId=newUuid(),controller=new AbortController(),active={requestId,controller,draftId:draft.id};job.current=active;
    setPending(true);setError("");setChat(items=>[...items,{role:"user" as const,text:text.trim()}].slice(-20));setText("");
    try{
      const r=await api<Receipt>("POST","/workflow-drafts/"+encodeURIComponent(base.id)+"/companion-proposal",{botId:bot.id,consent:true,expectedRevision,requestId,history:chat.slice(-6).map(m=>({role:m.role,text:m.text.slice(0,1000)})),text:text.trim()},controller.signal,accountId);
      if(job.current!==active||controller.signal.aborted||useStore.getState().user?.id!==accountId)return;
      const cur=latest.current;
      if(r.requestId!==requestId||r.draftId!==base.id||r.revision!==expectedRevision||r.botId!==bot.id||r.externalExecution!==false||r.persisted!==false||cur.revision!==expectedRevision||cur.dirty||!sameCompanionBase(cur.draft,base)){setError(stale);return;}
      const parsed=parseCompanionProposal(JSON.stringify(r.proposal)),candidate=applyCompanionProposal(base,parsed);
      setChat(items=>[...items,{role:"companion" as const,text:parsed.message}].slice(-20));
      if(parsed.operations.length){setProposal({receipt:{...r,proposal:parsed},base,candidate});onPreview(candidate);}
    }catch{if(job.current===active&&!controller.signal.aborted)setError(unavailable);}
    finally{if(job.current===active){job.current=null;setPending(false);}}
  };
  const dismiss=()=>{setProposal(null);onPreview(null);};
  return <aside className="wf-companion-panel" aria-label={title}>
    <header className="wf-companion-header">{bot&&<BotAvatar bot={bot} size={38} named missionState={pending?"working":"idle"}/>}<div><strong>{title}</strong><small>{revLabel} {revision}</small></div><button type="button" className="btn btn-small" onClick={()=>{cancel();dismiss();onClose();}} aria-label={close}><Icon name="close" size={16}/></button></header>
    {bots.length?<select className="input" aria-label={toggle} disabled={pending||!!proposal} value={bot?.id??""} onChange={e=>{setBotId(e.target.value);setConsent(false);setChat([]);setError("");}}>{bots.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>:<p>{noBot}</p>}
    <p className="wf-companion-note" role="note">{notice}</p>
    <div className="wf-companion-messages" ref={messagesRef} role="log" aria-live="polite">{chat.map((m,i)=><div key={i} data-role={m.role}><small>{m.role==="companion"?bot?.name:""}</small><p>{m.text}</p></div>)}{pending&&<p role="status">{working}</p>}</div>
    {proposal&&<section className="wf-companion-proposal" aria-label={changes}><h4>{changes}</h4><ol>{proposal.receipt.proposal.operations.map((o,i)=><li key={i}><strong>{o.op==="add"?"＋":o.op==="remove"||o.op==="unlink"?"−":o.op==="link"?"→":"✎"}</strong> {"label" in o?o.label:"source" in o?o.source+" → "+o.target:o.id}</li>)}</ol><p>{unconfigured}</p><div className="wf-companion-actions"><button type="button" className="btn btn-primary" disabled={busy||dirty} onClick={()=>{if(onApply(proposal.base,proposal.candidate))dismiss();else{dismiss();setError(stale);}}}>{apply}</button><button type="button" className="btn" onClick={dismiss}>{reject}</button></div></section>}
    {error&&<p role="alert">{error}</p>}{dirty&&<p role="status">{saveFirst}</p>}
    <form onSubmit={e=>{e.preventDefault();void send();}}>
      <label className="wf-companion-consent"><input type="checkbox" checked={consent} disabled={pending||!!proposal} onChange={e=>setConsent(e.target.checked)}/>{consentLabel}</label>
      <textarea className="input" aria-label={placeholder} placeholder={placeholder} value={text} maxLength={4000} rows={3} disabled={pending||!!proposal||dirty} onChange={e=>setText(e.target.value)}/>
      {pending?<button className="btn" type="button" onClick={()=>{cancel();setError(stopped);}}><Icon name="stop" size={16}/> {stop}</button>:<button className="btn btn-primary" type="submit" disabled={!bot||!consent||!text.trim()||dirty||busy||!!proposal}><Icon name="send" size={16}/> {propose}</button>}
    </form>
  </aside>;
}
