import { useSharingText } from "./artifactSharingText";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { api, ApiError, errText } from "../api";
import { useStore } from "../store";
import type { Row } from "../types";
import { atelierUrl, parseCall, recordsPath, replyChoices, validHello, type ArtifactCall } from "../lib/artifactBridge";
import { frameChange, onArtifactData } from "../lib/artifactLive";
import { findSecrets } from "../../../server/src/shared-secrets";
import { randomKey } from "../../../mobile/shared/sendKey";

interface FrameProps {
  token:string; src:string; title:string; enabled?:boolean; guest?:boolean;
  botId?:string; thread?:number; className?:string; style?:CSSProperties; onLoad?:()=>void;
}
type RecordValue={revision:number;value:unknown};
type Pending={call:ArtifactCall; key:string; sent?:Row; data?:RecordValue};
/** What a records request will do, shown before the person approves it (collection, entry, the value written). */
function recordSummary(r:Extract<ArtifactCall,{action:"records"}>) {
  const head=r.op+" · "+r.collection+(r.recordId?" / "+r.recordId:"");
  if(r.op==="list")return head+(r.query&&Object.keys(r.query).length?"\n"+JSON.stringify(r.query,null,2):"");
  return r.op==="create"||r.op==="update"?head+"\n"+JSON.stringify(r.value,null,2):head;
}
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
  const label=useSharingText();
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
  // ART-13: someone changed this app's data. A notice only (scope, collection), sent TO the app; it reloads by itself.
  useLayoutEffect(()=>{
    if(!available)return;
    return onArtifactData(n=>{if(n.token===token&&useStore.getState().user?.id===account)port.current?.postMessage(frameChange(n));});
  },[available,token,account]);
  async function accept(p:Pending){
    if(loading.current||!target||p.call.id!==current.current||!current.current||!visible()||!account)return;
    if(p.sent){
      if(findSecrets(selection).length){setError(label("frameWarn"));return;}
      if(selection.trim())finish(true,selection);return;
    }
    if(p.data){finish(true,p.call.action==="records"?p.data.value:p.data);return;}
    const call=p.call;
    const controller=new AbortController();
    cancel.current=controller;loading.current=true;setBusy(true);setError("");
    try {
      if(call.action==="records"){
        // ART-10: one structured entry or a page of them (server artifactdata.ts), after the person's approval.
        const url=recordsPath(token,target.version,call);
        const method=call.op==="list"||call.op==="get"?"GET":call.op==="create"?"POST":call.op==="update"?"PUT":"DELETE";
        const body=call.op==="create"?{id:call.recordId,value:call.value}:call.op==="update"?{value:call.value,revision:call.revision}:undefined;
        const result=await api<unknown>(method,url,body,controller.signal,account);
        if(controller.signal.aborted)return;
        if(method==="GET")setPending({...p,data:{revision:0,value:result}});
        else finish(true,result);
      } else if(call.action==="save"||call.action==="load"){
        const body=call.action==="save"?{revision:call.revision,value:call.value}:undefined;
        const data=await api<RecordValue>(body?"PUT":"GET","/pages/"+encodeURIComponent(token)+"/data/"+call.scope+"?version="+target.version,body,controller.signal,account);
        if(controller.signal.aborted)return;
        if(call.action==="save")finish(true,{revision:data.revision,value:call.value});
        else setPending({...p,data});
      } else {
        if(!botId||guest){finish(false);return;}
        const text="[Atelier] "+(call.action==="connect"?"@"+call.app+" ":"")+call.text;
        const {row}=await api<{row:Row}>("POST","/bots/"+encodeURIComponent(botId)+"/messages",
          {thread,artifact:token,artifactVersion:target.version,artifactAction:call.action,artifactApp:call.action==="connect"?call.app:undefined,text,clientKey:p.key},controller.signal,account);
        if(controller.signal.aborted)return;
        useStore.getState().addRows(botId,[row]);setPending({...p,sent:row});
      }
    } catch(e){
      if(controller.signal.aborted)return;
      if(e instanceof ApiError && e.status===409){finish(false,undefined,"conflict");setError(label("frameReload"));}
      else setError(errText(e));
    } finally {if(!controller.signal.aborted){loading.current=false;setBusy(false);}}
  }
  const r=pending?.call;
  const choices=pending?.sent?replyChoices(rows??[],pending.sent):[];
  return <>
    {pending&&r&&<section className="artifact-tools" aria-label={label("frameRequest")}>
      <div style={{maxHeight:280,overflow:"auto",width:"100%",overflowWrap:"anywhere"}}>
        <strong>{label("frameRequest")} · {"scope" in r?label(r.scope):r.action==="ask"?label("frameAsk"):label("frameConnect")+" "+r.app}</strong>
        <p>{"scope" in r?label("sensitive"):label("frameWarn")}</p>
        {pending.sent?<><p role="status">{label("frameWait")}</p>
          {choices.map(c=><button type="button" className="btn btn-small" key={c.seq} onClick={()=>setSelection(c.text)}>#{c.seq} {c.text.slice(0,70)}</button>)}
          <label>{label("frameReply")}<textarea className="input" rows={3} maxLength={16000} value={selection} onChange={e=>setSelection(e.target.value)}/></label>
        </>:<div style={{whiteSpace:"pre-wrap"}}>{"text" in r?r.text:r.action==="records"&&!pending.data?recordSummary(r):r.action==="save"?JSON.stringify(r.value,null,2):pending.data?JSON.stringify(pending.data.value,null,2):""}</div>}
        <button type="button" className="btn btn-small" disabled={busy} onClick={()=>finish(false)}>{pending.sent?label("frameClose"):label("frameCancel")}</button>
        <button type="button" className="btn btn-small btn-primary" disabled={busy||!!pending.sent&&!selection.trim()} onClick={()=>void accept(pending)}>
          {pending.sent?label("frameRelease"):pending.data?label("frameReturnData"):r.action==="load"||(r.action==="records"&&(r.op==="list"||r.op==="get"))?label("frameRead"):r.action==="records"?(r.op==="delete"?label("frameClear"):label("frameWrite")):r.action==="save"?(r.value===null?label("frameClear"):label("frameWrite")):label("frameSend")}
        </button>
      </div>
    </section>}
    {error&&<p role="alert">{error}</p>}
    <iframe ref={ref} className={className} src={target?.href??src} title={title}
      sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" style={style}
      onLoad={()=>{if(++loads.current>1){port.current?.close();port.current=null;reset();}onLoad?.();}}/>
  </>;
}
