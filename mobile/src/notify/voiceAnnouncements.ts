import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import * as Notifications from "expo-notifications";
import { useStore } from "../state/store";
import { usePrefs } from "../state/prefs";
import { useCall } from "../voice/call";
import { useListen } from "../voice/listen";
import { voiceNative } from "../voice/native";
import { recognitionLang } from "../voice/text";
import { t, getLocale } from "../i18n";
import { isNativeNotification } from "../../../server/src/clientshared/nativePushContract";

interface AppleSpeech {
  speakAnnouncement(text:string,language:string):Promise<boolean>;
  stopAnnouncement():Promise<unknown>;
}
const apple=Platform.OS==="ios"?requireOptionalNativeModule<AppleSpeech>("SklubotLiveActivity"):null;
export const announcementsAvailable=Platform.OS==="ios"?!!apple:Platform.OS==="android"&&!!voiceNative;

/** Speak only a locally translated generic sentence in the foreground. Never read remote/private content,
 * never use paid synthesis, never interrupt a voice call or a reply being read.
 */
export function useVoiceAnnouncements() {
  const boot=useStore(s=>s.boot);
  const account=useStore(s=>s.user?.id);
  const enabled=usePrefs(p=>p.loaded && p.notify && p.nativeNotify && p.voiceAnnouncements);
  useEffect(()=>{
    if(boot!=="ready"||!account||!enabled||!announcementsAvailable)return;
    const seen=new Set<string>();
    let active=true, speaking=false;
    const stop=()=>{
      if(!speaking)return;
      speaking=false;
      try {
        if(apple)void apple.stopAnnouncement().catch(()=>undefined);
        else if(!useCall.getState().call && !useListen.getState().key)voiceNative?.stopSpeaking();
      }catch{/* device voice unavailable */}
    };
    const callOff=useCall.subscribe(s=>{if(s.call)stop();});
    const listenOff=useListen.subscribe(s=>{if(s.key)stop();});
    const stateSub=AppState.addEventListener("change",state=>{if(state!=="active")stop();});
    const canSpeak=()=>{
      const s=useStore.getState(),p=usePrefs.getState();
      return active&&AppState.currentState==="active"&&s.boot==="ready"&&s.user?.id===account&&
        p.notify&&p.nativeNotify&&p.voiceAnnouncements&&!useCall.getState().call&&!useListen.getState().key;
    };
    const sub=Notifications.addNotificationReceivedListener(n=>{
      if(!canSpeak()||!isNativeNotification(n.request.content.data)||seen.has(n.request.identifier))return;
      seen.add(n.request.identifier);
      if(seen.size>100){const oldest=seen.values().next().value;if(oldest!==undefined)seen.delete(oldest);}
      const sentence=t("notify.voice.generic"),language=recognitionLang(undefined,getLocale());
      try{
        if(apple){
          speaking=true;
          void apple.speakAnnouncement(sentence,language).then(ok=>{if(!ok)speaking=false;else if(!canSpeak())stop();}).catch(()=>{speaking=false;});
        }else if(voiceNative){
          speaking=true;
          voiceNative.speak("sklubot-notification-"+Date.now(),sentence,language,1);
        }
      }catch{speaking=false;}
    });
    return()=>{active=false;sub.remove();stateSub.remove();callOff();listenOff();stop();};
  },[boot,account,enabled]);
}
