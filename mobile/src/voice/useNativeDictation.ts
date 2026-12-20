import { useEffect, useRef, useState } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { getLocale } from "../i18n";
import { useStore } from "../state/store";
import { useCall } from "./call";
import { voiceNative } from "./native";
import { startDictation } from "./dictationNativeCore";
import type { DictationSegment } from "../../../server/src/clientshared/dictationTranscript";

type Phase = "idle" | "starting" | "recording" | "finishing";
type Failure = "unavailable" | "permission" | "failed";
export function useNativeDictation(bot: string, onText:(text:string)=>void, onError:(failure:Failure)=>void) {
  const [phase,setPhase]=useState<Phase>("idle"),[preview,setPreview]=useState("");
  const ref=useRef<{cancel():void;stop?():void}|null>(null);
  const supported=Platform.OS==="android" && typeof voiceNative?.startDictation==="function" && typeof voiceNative?.stopDictation==="function";
  useEffect(()=>{
    const app=AppState.addEventListener("change",state=>{if(state!=="active") ref.current?.cancel();});
    const call=useCall.subscribe(state=>{if(state.call) ref.current?.cancel();});
    const store=useStore.subscribe((s,p)=>{if(s.client!==p.client || s.user?.id!==p.user?.id || s.openBotId!==p.openBotId) ref.current?.cancel();});
    return ()=>{app.remove();call();store();ref.current?.cancel();};
  },[bot]);
  async function begin(){
    const native=voiceNative, {client,user}=useStore.getState();
    if(!supported || !native || !client || !user || ref.current || useCall.getState().call) return;
    const sessionId=`android-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const controller=new AbortController();
    let capture:ReturnType<typeof startDictation>|undefined;
    const owner={
      cancel(){controller.abort();capture?.cancel();clear();},
      stop(){if(capture){setPhase("finishing");capture.stop();}},
    };
    function clear(){if(ref.current===owner){ref.current=null;setPhase("idle");setPreview("");}}
    function current(){const s=useStore.getState();return ref.current===owner && !controller.signal.aborted && s.client===client && s.user?.id===user?.id && !useCall.getState().call;}
    const fail=(reason:Failure)=>{if(current()){owner.cancel();onError(reason);}else owner.cancel();};
    ref.current=owner;setPhase("starting");
    const lang=getLocale().split("-")[0];
    const query=(language:string)=>`/voice/dictation?bot=${encodeURIComponent(bot)}&lang=${encodeURIComponent(language)}`;
    const fetchDictation=async <T>(path:string,init:RequestInit,signal:AbortSignal,timeout:number):Promise<{ok:boolean;data:T|null}>=>{
      const abort=new AbortController(), cancel=()=>abort.abort();
      signal.addEventListener("abort",cancel,{once:true});
      if(signal.aborted) cancel();
      const timer=setTimeout(cancel,timeout);
      try {
        const response=await fetch(client.url(path),{
          ...init,headers:{...client.authHeaders(),...init.headers},credentials:"omit",redirect:"error",signal:abort.signal,
        });
        return {ok:response.ok,data:response.ok ? await response.json() as T : null};
      } finally {clearTimeout(timer);signal.removeEventListener("abort",cancel);}
    };
    type Capability={available:boolean;sampleRate:number;mode:string;reason?:string;languages?:string[]};
    try {
      let language=lang;
      let {data:info}=await fetchDictation<Capability>(query(language),{},controller.signal,12000);
      if(!current()) return owner.cancel();
      if(info?.reason==="unsupported_language" && Array.isArray(info.languages) && info.languages.includes("auto")){
        language="auto";
        ({data:info}=await fetchDictation<Capability>(query(language),{},controller.signal,12000));
      }
      if(!current()) return owner.cancel();
      if(info?.available!==true || info.sampleRate!==16000 || info.mode!=="windowed") return fail("unavailable");
      const permission=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if(!current()) return owner.cancel();
      if(permission!==PermissionsAndroid.RESULTS.GRANTED) return fail("permission");
      const pcm=native.addListener("onDictationPcm",event=>{
        if(event.session!==sessionId || !current() || !capture) return;
        try{capture.audio(Uint8Array.from(atob(event.data),c=>c.charCodeAt(0)));}catch(e){capture.fail(e);}
      });
      const errors=native.addListener("onDictationError",event=>{if(event.session===sessionId && current()) capture?.fail("microphone");});
      capture=startDictation({sessionId,
        release(){pcm.remove();errors.remove();try{native.stopDictation?.();}catch{}},
        onPreview(text){if(current())setPreview(text);},
        onFinal(text){if(current()){clear();onText(text);}},
        onError(){fail("failed");},
        async request(job,body,signal){
          if(!current()) throw new Error("cancelled");
          const path=query(language)+`&sessionId=${sessionId}&segment=${job.segment}&revision=${job.revision}&final=${Number(job.final)}`;
          const r=await fetchDictation<DictationSegment>(path,{method:"POST",body,headers:{"Content-Type":"audio/wav"}},signal,46000);
          if(!r.data) throw new Error("Dictation unavailable");
          return r.data;
        },
      });
      if(!native.startDictation?.(sessionId)) return fail("unavailable");
      if(current())setPhase("recording");else owner.cancel();
    } catch {fail("failed");}
  }
  return {supported,phase,preview,begin,stop:()=>ref.current?.stop?.(),cancel:()=>ref.current?.cancel()};
}
