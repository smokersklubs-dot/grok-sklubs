import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { api, ApiError, errText } from "../api";
import { useStore } from "../store";
import type { Row } from "../types";
import { atelierUrl, parseCall, replyChoices, validHello, type ArtifactCall } from "../lib/artifactBridge";
import { findSecrets } from "../../../server/src/shared-secrets";
import { randomKey } from "../../../mobile/shared/sendKey";

interface FrameProps {
  token:string; src:string; title:string; enabled?:boolean; guest?:boolean;
  botId?:string; thread?:number; className?:string; style?:CSSProperties; onLoad?:()=>void;
}
const copy={
  fr:{request:"Demande de l’aperçu",personal:"Données personnelles",shared:"Données partagées",read:"Voir les données avant transmission",write:"Enregistrer ces données",clear:"Effacer ces données",cancel:"Refuser",ask:"Demander au bot",connect:"Demander au bot via",send:"Envoyer au chat",reply:"Choisir le texte à transmettre à l’aperçu",release:"Transmettre ce texte",returnData:"Transmettre ces données",wait:"Demande envoyée. Suivez le bot et ses autorisations dans le chat.",close:"Fermer sans transmettre la réponse",warn:"Le bot utilise ses autorisations habituelles. Vérifiez le texte et les coûts éventuels. Ne transmettez aucun secret.",reload:"Version modifiée. Rouvrez l’aperçu ou rechargez les données."},
  en:{request:"Preview request",personal:"Personal data",shared:"Shared data",read:"Review data before sharing",write:"Save these data",clear:"Clear these data",cancel:"Decline",ask:"Ask the bot",connect:"Ask the bot via",send:"Send to chat",reply:"Choose text to share with the preview",release:"Share this text",returnData:"Share these data",wait:"Request sent. Follow the bot and approvals in chat.",close:"Close without sharing the reply",warn:"The bot uses its existing permissions. Review the text and possible costs. Do not share secrets.",reload:"Version changed. Reopen the preview or reload the data."}
};
type RecordValue={revision:number;value:unknown};
type Pending={call:ArtifactCall; key:string; sent?:Row; data?:RecordValue};
export function ArtifactFrame(props:FrameProps) {
  const account=useStore(s=>s.user?.id);
  return <FrameSession key={JSON.stringify([account,props.src,props.botId,props.thread,props.enabled,props.guest])} {...props} account={account}/>;
}
function FrameSession({src,token,title,guest,botId,thread,className="artifact-canvas",style,onLoad,enabled=true,account}:FrameProps & {account?:string}) {
  const ref=useRef<HTMLIFrameElement>(null);
  const [nonce]=useState(()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join(""));
  const target=enabled&&account?atelierUrl(src,token,location.origin,nonce):null;
  const [pending,setPending]=useState<Pending|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [selection,setSelection]=useState("");
  const port=useRef<MessagePort|null>(null);
  const current=useRef(0);
  const loading=useRef(false);
  const cancel=useRef<AbortController|null>(null);
  const loads=useRef(0);
  const rows=useStore(s=>botId&&pending?.sent?s.threads[botId]?.rows:undefined);
  const words=useStore(s=>copy[s.locale as keyof typeof copy]??copy.en);
  const available=!!target;
  const visible=()=>document.visibilityState==="visible" && !!ref.current?.getClientRects().length && useStore.getState().user?.id===account;
  function reset(){
    cancel.current?.abort(); cancel.current=null; current.current=0; loading.current=false;
    setBusy(false);setPending(null);setError("");setSelection("");
  }
  function finish(ok:boolean,value?:unknown,reason="denied"){
    port.current?.postMessage({id:current.current,ok,value,error:ok?undefined:reason});
    reset();
  }
  useLayoutEffect(()=>{
    if(!available)return;
    let last=0;
    function open(event:MessageEvent){
      if(port.current||loads.current>1||!validHello(event,ref.current?.contentWindow??null,nonce))return;
      const receiver=event.ports[0];
      port.current=receiver;
      receiver.onmessage=e=>{
        if(port.current!==receiver)return;
        if(e.data?.action==="cancel"&&current.current===e.data.id){reset();return;}
        const call=parseCall(e.data);
        if(!call||call.id<=last||current.current||!visible()||((call.action==="ask"||call.action==="connect")&&(guest||!botId))){
          if(Number.isSafeInteger(e.data?.id))receiver.postMessage({id:e.data.id,ok:false,error:"unavailable"});
          return;
        }
        last=call.id;current.current=last;
        setPending({call,key:randomKey()});
      };
    }
    window.addEventListener("message",open);
    return ()=>{window.removeEventListener("message",open);port.current?.close();port.current=null;cancel.current?.abort();};
  },[available,nonce,account,guest,botId]);
  async function accept(p:Pending){
    if(loading.current||!target||p.call.id!==current.current||!current.current||!visible()||!account)return;
    if(p.sent){
      if(findSecrets(selection).length){setError(words.warn);return;}
      if(selection.trim())finish(true,selection);return;
    }
    if(p.data){finish(true,p.data);return;}
    const call=p.call;
    const controller=new AbortController();
    cancel.current=controller;loading.current=true;setBusy(true);setError("");
    try {
      if(call.action==="save"||call.action==="load"){
        const body=call.action==="save"?{revision:call.revision,value:call.value}:undefined;
        const data=await api<RecordValue>(body?"PUT":"GET","/pages/"+encodeURIComponent(token)+"/data/"+call.scope+"?version="+target.version,body,controller.signal,account);
        if(controller.signal.aborted)return;
        if(call.action==="save")finish(true,{revision:data.revision,value:call.value});
        else setPending({...p,data});
      } else {
        if(!botId||guest){finish(false);return;}
        const text="[Atelier] "+(call.action==="connect"?"@"+call.app+" ":"")+call.text;
        const {row}=await api<{row:Row}>("POST","/bots/"+encodeURIComponent(botId)+"/messages",
          {thread,artifact:token,artifactVersion:target.version,artifactAction:call.action,text,clientKey:p.key},controller.signal,account);
        if(controller.signal.aborted)return;
        useStore.getState().addRows(botId,[row]);setPending({...p,sent:row});
      }
    } catch(e){
      if(controller.signal.aborted)return;
      if(e instanceof ApiError && e.status===409){finish(false,undefined,"conflict");setError(words.reload);}
      else setError(errText(e));
    } finally {if(!controller.signal.aborted){loading.current=false;setBusy(false);}}
  }
  const r=pending?.call;
  const choices=pending?.sent?replyChoices(rows??[],pending.sent):[];
  return <>
    {pending&&r&&<section className="artifact-tools" aria-label={words.request}>
      <div style={{maxHeight:280,overflow:"auto",width:"100%",overflowWrap:"anywhere"}}>
        <strong>{words.request} · {"scope" in r?words[r.scope]:r.action==="ask"?words.ask:words.connect+" "+r.app}</strong>
        <p>{words.warn}</p>
        {pending.sent?<><p role="status">{words.wait}</p>
          {choices.map(c=><button type="button" className="btn btn-small" key={c.seq} onClick={()=>setSelection(c.text)}>#{c.seq} {c.text.slice(0,70)}</button>)}
          <label>{words.reply}<textarea className="input" rows={3} maxLength={16000} value={selection} onChange={e=>setSelection(e.target.value)}/></label>
        </>:<div style={{whiteSpace:"pre-wrap"}}>{"text" in r?r.text:r.action==="save"?JSON.stringify(r.value,null,2):pending.data?JSON.stringify(pending.data.value,null,2):""}</div>}
        <button type="button" className="btn btn-small" disabled={busy} onClick={()=>finish(false)}>{pending.sent?words.close:words.cancel}</button>
        <button type="button" className="btn btn-small btn-primary" disabled={busy||!!pending.sent&&!selection.trim()} onClick={()=>void accept(pending)}>
          {pending.sent?words.release:pending.data?words.returnData:r.action==="load"?words.read:r.action==="save"?(r.value===null?words.clear:words.write):words.send}
        </button>
      </div>
    </section>}
    {error&&<p role="alert">{error}</p>}
    <iframe ref={ref} className={className} src={target?.href??src} title={title}
      sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" style={style}
      onLoad={()=>{if(++loads.current>1){port.current?.close();port.current=null;reset();}onLoad?.();}}/>
  </>;
}
