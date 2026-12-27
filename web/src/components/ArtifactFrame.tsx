import { useSharingText } from "./artifactSharingText";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { api, ApiError, errText } from "../api";
import { useStore } from "../store";
import type { Row } from "../types";
import { atelierUrl, parseCall, recordsPath, replyChoices, validHello, type ArtifactCall } from "../lib/artifactBridge";
import { frameChange, onArtifactData } from "../lib/artifactLive";
import { findSecrets } from "../../../server/src/shared-secrets";
import { randomKey } from "../../../mobile/shared/sendKey";
import { copyText, downloadText, pickTextFile, showNotification, type PickedFile } from "../lib/artifactSystem";
import { fileSize } from "../lib/format";
import { createBody, deviceStore, enqueue, flush, hasProvisionalTarget, localId, pending as queued, PROVISIONAL_REVISION_MIN, queuedAnswer, recall, remember, type Op } from "../lib/artifactOffline";

interface FrameProps {
  token:string; src:string; title:string; enabled?:boolean; guest?:boolean;
  botId?:string; thread?:number; className?:string; style?:CSSProperties; onLoad?:()=>void;
}
type RecordValue={revision:number;value:unknown};
type Pending={call:ArtifactCall; key:string; sent?:Row; data?:RecordValue; file?:PickedFile; offline?:boolean};
type Label=ReturnType<typeof useSharingText>;
const SYSTEM=new Set<ArtifactCall["action"]>(["notify","copy","saveFile","openFile"]);
const size=(text:string)=>fileSize(new TextEncoder().encode(text).length);
const excerpt=(text:string)=>text.length>4000?text.slice(0,4000)+"\n…":text;
/** What the request will do, shown before any approval. */
function heading(r:ArtifactCall,label:Label) {
  switch(r.action){
    case "load": case "save": return label(r.scope);
    case "ask": return label("frameAsk");
    case "connect": return label("frameConnect")+" "+r.app;
    case "notify": return label("sysNotify");
    case "copy": return label("sysCopy");
    case "saveFile": return label("sysSave");
    case "openFile": return label("sysOpen");
    case "records": return label(r.scope);
  }
}
function details(p:Pending,label:Label) {
  const r=p.call;
  if(p.file)return p.file.name+" · "+size(p.file.text)+"\n\n"+excerpt(p.file.text);
  switch(r.action){
    case "notify": return r.title+(r.body?"\n\n"+r.body:"");
    case "copy": case "ask": case "connect": return r.text;
    case "saveFile": return r.name+" · "+size(r.text)+" · "+r.mime+"\n\n"+excerpt(r.text);
    case "openFile": return label("sysOpenLimit")+(r.accept?"\n"+label("sysAccept")+" "+r.accept:"");
    case "save": return JSON.stringify(r.value,null,2);
    case "load": return p.data?JSON.stringify(p.data.value,null,2):"";
    case "records": return p.data?JSON.stringify(p.data.value,null,2):recordSummary(r);
  }
}
function action(p:Pending,label:Label) {
  const r=p.call;
  if(p.sent)return label("frameRelease");
  if(p.data)return label("frameReturnData");
  if(p.file)return label("sysShareFile");
  switch(r.action){
    case "load": return label("frameRead");
    case "save": return r.value===null?label("frameClear"):label("frameWrite");
    case "notify": return label("sysNotifyOk");
    case "copy": return label("sysCopyOk");
    case "saveFile": return label("sysSaveOk");
    case "openFile": return label("sysPick");
    case "records": return r.op==="list"||r.op==="get"?label("frameRead"):r.op==="delete"?label("frameClear"):label("frameWrite");
    default: return label("frameSend");
  }
}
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
  const [sync,setSync]=useState<{waiting:number;conflicts:number;refused:number}>({waiting:0,conflicts:0,refused:0});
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
        if(!call||call.id<=last||current.current||!visible()||((call.action==="ask"||call.action==="connect")&&(guest||!botId))||(call.action==="notify"&&guest)){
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
  // ART-13 offline: queued changes leave as soon as the server answers again (on open, on "online", after each answer).
  const syncing=useRef(false);
  async function sendQueued(){
    const store=deviceStore();
    if(!store||!account||guest||syncing.current||!available)return;
    syncing.current=true;
    try {
      const r=await flush(store,account,token,op=>api(op.method,op.path,op.body,undefined,account));
      for(const op of r.sent)port.current?.postMessage(frameChange({token,scope:op.scope,collection:op.collection}));
      setSync(s=>({waiting:queued(store,account,token).length,conflicts:s.conflicts+r.conflicts.length,refused:s.refused+r.refused.length}));
    } finally {syncing.current=false;}
  }
  useLayoutEffect(()=>{
    if(!available||guest)return;
    const store=deviceStore();
    if(store&&account)setSync(s=>({...s,waiting:queued(store,account,token).length}));
    void sendQueued();
    const online=()=>void sendQueued();
    window.addEventListener("online",online);
    return ()=>window.removeEventListener("online",online);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[available,token,account,guest]);
  /** Unreachable server during a data request: answer from this device (reads) or queue the approved change (writes). */
  function offline(p:Pending,path:string,method:"GET"|"POST"|"PUT"|"DELETE",body:unknown):boolean{
    const store=deviceStore();
    const call=p.call;
    if(!store||!account||guest||(call.action!=="records"&&call.action!=="load"&&call.action!=="save"))return false;
    if(method==="GET"){
      const copy=recall(store,account,path);
      if(copy===undefined){setError(label("offlineNoCopy"));return true;}
      const value=copy&&typeof copy==="object"?{...copy as object,offline:true}:copy;
      setPending({...p,offline:true,data:call.action==="records"?{revision:0,value}:value as RecordValue});
      return true;
    }
    const op:Op={id:localId(),at:Date.now(),method:method as Op["method"],path,body,scope:call.scope,
      ...(call.action==="records"?{collection:call.collection,recordId:call.recordId??(body as {id:string}).id}:{})};
    if(call.action==="records"&&typeof call.revision==="number"&&call.revision>=PROVISIONAL_REVISION_MIN&&!hasProvisionalTarget(store,account,token,op)){
      finish(false,undefined,"conflict");setError(label("frameReload"));return true;
    }
    if(!enqueue(store,account,token,op)){setError(label("offlineFull"));return true;}
    setSync(s=>({...s,waiting:queued(store,account,token).length}));
    finish(true,call.action==="save"?{...queuedAnswer(op) as object,value:call.value}:queuedAnswer(op));
    return true;
  }
  async function accept(p:Pending){
    if(loading.current||!target||p.call.id!==current.current||!current.current||!visible()||!account)return;
    if(p.sent){
      if(findSecrets(selection).length){setError(label("frameWarn"));return;}
      if(selection.trim())finish(true,selection);return;
    }
    if(p.data){finish(true,p.call.action==="records"?p.data.value:p.data);return;}
    if(p.file){
      if(findSecrets(p.file.text).length){setError(label("sysFileSecret"));return;}
      finish(true,p.file);return;
    }
    const call=p.call;
    if(SYSTEM.has(call.action)){await system(p);return;}
    const controller=new AbortController();
    cancel.current=controller;loading.current=true;setBusy(true);setError("");
    try {
      if(call.action==="records"){
        // ART-10: one structured entry or a page of them (server artifactdata.ts), after the person's approval.
        const url=recordsPath(token,target.version,call);
        const method=call.op==="list"||call.op==="get"?"GET":call.op==="create"?"POST":call.op==="update"?"PUT":"DELETE";
        const body=call.op==="create"?createBody(call.recordId,call.value):call.op==="update"?{value:call.value,revision:call.revision}:undefined;
        // A newly created offline record has a temporary revision. Even if the network is back, its
        // approved follow-up edits must join the same queue, not race the acknowledged creation.
        if(typeof call.revision==="number"&&call.revision>=PROVISIONAL_REVISION_MIN){
          if(!offline(p,url,method,body)){finish(false,undefined,"conflict");setError(label("frameReload"));}
          return;
        }
        let result:unknown;
        try { result=await api<unknown>(method,url,body,controller.signal,account); }
        catch(e){
          if(controller.signal.aborted)return;
          if(e instanceof ApiError&&e.status===0&&offline(p,url,method,body))return;
          throw e;
        }
        if(controller.signal.aborted)return;
        void sendQueued();
        const store=deviceStore();
        if(method==="GET"){if(store&&account&&!guest)remember(store,account,url,result);setPending({...p,data:{revision:0,value:result}});}
        else finish(true,result);
      } else if(call.action==="save"||call.action==="load"){
        const body=call.action==="save"?{revision:call.revision,value:call.value}:undefined;
        const path="/pages/"+encodeURIComponent(token)+"/data/"+call.scope+"?version="+target.version;
        let data:RecordValue;
        try { data=await api<RecordValue>(body?"PUT":"GET",path,body,controller.signal,account); }
        catch(e){
          if(controller.signal.aborted)return;
          if(e instanceof ApiError&&e.status===0&&offline(p,path,body?"PUT":"GET",body))return;
          throw e;
        }
        if(controller.signal.aborted)return;
        void sendQueued();
        {const store=deviceStore();if(!body&&store&&account&&!guest)remember(store,account,path,data);}
        if(call.action==="save")finish(true,{revision:data.revision,value:call.value});
        else setPending({...p,data});
      } else if(call.action==="ask"||call.action==="connect"){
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
  /** ART-09: runs from the approval click itself, so the browser sees a user gesture. */
  async function system(p:Pending){
    const call=p.call;
    if(call.action==="saveFile"){downloadText(call.name,call.text,call.mime);finish(true,true);return;}
    const refuse=(reason:string,message:Parameters<Label>[0])=>{finish(false,undefined,reason);setError(label(message));};
    loading.current=true;setError("");
    try {
      if(call.action==="notify"||call.action==="copy"){
        const done=call.action==="notify"?await showNotification(call.title,call.body,()=>current.current===call.id):await copyText(call.text);
        if(current.current!==call.id)return;
        if(done)finish(true,true);else refuse("blocked",call.action==="notify"?"sysNotifyBlocked":"sysCopyBlocked");
      } else if(call.action==="openFile"){
        const file=await pickTextFile(call.accept);
        if(current.current!==call.id)return;
        if(file==="too_large")refuse("too_large","sysFileTooLarge");
        else if(file)setPending({...p,file});
      }
    } finally {if(current.current===call.id)loading.current=false;}
  }
  const r=pending?.call;
  const choices=pending?.sent?replyChoices(rows??[],pending.sent):[];
  return <>
    {pending&&r&&<section className="artifact-tools" aria-label={label("frameRequest")}>
      <div style={{maxHeight:280,overflow:"auto",width:"100%",overflowWrap:"anywhere"}}>
        <strong>{label("frameRequest")} · {heading(r,label)}</strong>
        <p>{"scope" in r?label("sensitive"):SYSTEM.has(r.action)?label("sysWarn"):label("frameWarn")}</p>
        {pending.sent?<><p role="status">{label("frameWait")}</p>
          {choices.map(c=><button type="button" className="btn btn-small" key={c.seq} onClick={()=>setSelection(c.text)}>#{c.seq} {c.text.slice(0,70)}</button>)}
          <label>{label("frameReply")}<textarea className="input" rows={3} maxLength={16000} value={selection} onChange={e=>setSelection(e.target.value)}/></label>
        </>:<div style={{whiteSpace:"pre-wrap"}}>{pending.offline&&<p role="status">{label("offlineCopy")}</p>}{details(pending,label)}</div>}
        <button type="button" className="btn btn-small" disabled={busy} onClick={()=>finish(false)}>{pending.sent?label("frameClose"):label("frameCancel")}</button>
        <button type="button" className="btn btn-small btn-primary" disabled={busy||!!pending.sent&&!selection.trim()} onClick={()=>void accept(pending)}>
          {action(pending,label)}
        </button>
      </div>
    </section>}
    {error&&<p role="alert">{error}</p>}
    {sync.waiting>0&&<p role="status" className="artifact-offline">{label("offlineWaiting")} ({sync.waiting})</p>}
    {sync.conflicts+sync.refused>0&&<p role="alert" className="artifact-offline">{label("offlineConflict")} ({sync.conflicts+sync.refused})</p>}
    <iframe ref={ref} className={className} src={target?.href??src} title={title}
      sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" style={style}
      onLoad={()=>{if(++loads.current>1){port.current?.close();port.current=null;reset();}onLoad?.();}}/>
  </>;
}
