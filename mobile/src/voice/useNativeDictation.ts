import { useEffect, useRef, useState } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { useStore } from "../state/store";
import { fromBase64 } from "../lib/screen";
import { getLocale, t } from "../i18n";
import type { Bot } from "../api/types";
import { callsAvailable, useCall } from "./call";
import { useListen } from "./listen";
import { voiceNative } from "./native";
import { recognitionLang } from "./text";
import { NativeDictation, type NativeDictationState, type NativeDictationError } from "./dictation";

async function micPermission(): Promise<"granted" | "denied" | "blocked"> {
  if (Platform.OS === "ios") return voiceNative?.requestMicrophonePermission?.() ?? "denied";
  const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(perm)) return "granted";
  const r = await PermissionsAndroid.request(perm);
  return r === PermissionsAndroid.RESULTS.GRANTED ? "granted" : r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "blocked" : "denied";
}
function message(error: NativeDictationError): string {
  if (error === "blocked") return t("call.micBlocked");
  if (error === "denied") return t("composer.dictationPermission");
  if (error === "busy") return t("composer.dictationBusy");
  if (error === "unavailable") return t("composer.dictationUnavailable");
  return t("composer.dictationFailed");
}

/** Owns an instance for exactly one bot, account and server. Native calls/read-aloud can preempt this lease. */
export function useNativeDictation(bot: Bot, onText: (text: string, lang: string) => void, onError: (message: string) => void) {
  const [state,setState]=useState<NativeDictationState>("idle");
  const current=useRef<NativeDictation|null>(null);
  const callbacks=useRef({onText,onError});callbacks.current={onText,onError};
  const userId=useStore(s=>s.user?.id);
  const client=useStore(s=>s.client);
  const inCall=useCall(s=>!!s.call);
  const listening=useListen(s=>s.status==="loading" || s.status==="playing");
  useEffect(()=>{setState("idle");return ()=>{const d=current.current;current.current=null;d?.cancel();};},[bot.id,userId,client]);
  const start=()=>{
    if(current.current)return;
    const native=voiceNative;
    if(!callsAvailable || !native){callbacks.current.onError(t("composer.dictationUnavailable"));return;}
    if(useCall.getState().call || (useListen.getState().status==="loading" || useListen.getState().status==="playing")){callbacks.current.onError(t("composer.dictationBusy"));return;}
    const store=useStore.getState();
    const account=store.user?.id, api=store.client, origin=store.origin;
    const lang=recognitionLang(bot.voice,getLocale());
    const active=()=>{
      const s=useStore.getState(),b=s.bots[bot.id];
      return !!account && s.user?.id===account && s.boot==="ready" && !!api?.hasSession &&
        s.client===api && s.origin===origin && (!s.openBotId || s.openBotId===bot.id) &&
        !!b && (!b.access || b.access.canTalk) && !useCall.getState().call && !(useListen.getState().status==="loading" || useListen.getState().status==="playing");
    };
    if(!active() || !api){callbacks.current.onError(t("composer.dictationUnavailable"));return;}
    let cleanup=()=>{};
    const d: NativeDictation = new NativeDictation({
      active,
      available:async()=>!!(await api.get<{status:{dictation?:boolean}}>(`/bots/${encodeURIComponent(bot.id)}/voice`)).status.dictation,
      permission:micPermission,
      begin(frame,failure){
        if(!active() || AppState.currentState!=="active")throw new Error("capture unavailable");
        let begun=false,released=false;
        const subs: {remove():void}[]=[];
        const release=()=>{if(released)return;released=true;for(const s of subs)s.remove();
          if(begun){try{native.stopCapture();}catch{}try{native.end();}catch{}}
        };
        try{
          subs.push(native.addListener("onPcm",e=>{try{frame(fromBase64(e.data),e.level);}catch{failure();}}));
          subs.push(native.addListener("onFocus",e=>{if(e.state!=="gain")failure();}));
          subs.push(native.addListener("onError",e=>{if(e.where==="capture" || e.where==="service")failure();}));
          subs.push(native.addListener("onHangUp",()=>d.cancel()));
          begun=true;native.begin(false,t("composer.dictation"),t("composer.dictationRecording"),t("common.cancel"));
          if(current.current!==d || !active() || !native.startCapture())throw new Error("capture unavailable");
          return release;
        }catch(e){release();throw e;}
      },
      transcribe:async wav=>{
        const r=await api.request<{text:string}>("POST",`/voice/transcribe?bot=${encodeURIComponent(bot.id)}&lang=${encodeURIComponent(lang)}`,undefined,{raw:{body:wav,contentType:"audio/wav"},timeoutMs:50_000});
        return typeof r.text==="string"?r.text:"";
      },
      state:p=>{if(p==="idle")cleanup();if(current.current===d){setState(p);if(p==="idle")current.current=null;}},
      text:x=>{if(current.current===d && active())callbacks.current.onText(x,lang);},
      error:e=>{if(current.current===d)callbacks.current.onError(message(e));},
      setTimer:(fn,ms)=>setTimeout(fn,ms),
      clearTimer:id=>clearTimeout(id as ReturnType<typeof setTimeout>),
    });
    current.current=d;
    const check=()=>{if(!active())d.cancel();};
    const storeOff=useStore.subscribe(check),callOff=useCall.subscribe(check),listenOff=useListen.subscribe(check);
    const background=AppState.addEventListener("change",next=>{if(next==="background")d.cancel();});
    cleanup=()=>{storeOff();callOff();listenOff();background.remove();};
    void d.start();
  };
  return {state,available:callsAvailable,busy:inCall||listening,start,stop:()=>void current.current?.stop(),cancel:()=>current.current?.cancel()};
}
