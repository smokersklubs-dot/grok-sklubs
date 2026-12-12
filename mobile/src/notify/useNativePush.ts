import { useEffect } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { create } from "zustand";
import { useStore } from "../state/store";
import { usePrefs } from "../state/prefs";
import { nativePushBuilt, refreshNativePush } from "./nativePush";
import type { NativePushStatus } from "../../../server/src/clientshared/nativePushContract";

export const useRemotePushStatus=create<{status:NativePushStatus|null;failed:boolean}>(()=>({status:null,failed:false}));
/** Refresh on foreground/while open and on token changes; no permission prompts or opt-in here. */
export function useNativePushRefresh() {
  const boot=useStore(s=>s.boot);
  const client=useStore(s=>s.client);
  const userId=useStore(s=>s.user?.id);
  const selected=usePrefs(p=>p.nativeNotify && p.notify);
  useEffect(()=>{
    useRemotePushStatus.setState({status:null,failed:false});
    if (!nativePushBuilt || boot!=="ready" || !client || !userId || !selected) return;
    let active=true;
    let serial=Promise.resolve();
    const current=()=>active && useStore.getState().boot==="ready" &&
      useStore.getState().client===client && useStore.getState().user?.id===userId &&
      usePrefs.getState().nativeNotify && usePrefs.getState().notify;
    // A getDevicePushToken call may emit a token event; the event path never calls it again.
    let lastToken: string | null = null;
    const refresh=(token?:Notifications.DevicePushToken)=>{
      if (token && typeof token.data === "string" && lastToken === token.data) return;
      if (token && typeof token.data === "string") lastToken = token.data;
      serial=serial.then(async()=>{
        if (!current()) return;
        try {
          const status=await refreshNativePush(client,token);
          if (current()) useRemotePushStatus.setState({status,failed:false});
        } catch { lastToken = null; if (current()) useRemotePushStatus.setState({failed:true}); }
      });
    };
    refresh();
    const foreground=AppState.addEventListener("change",state=>{if(state==="active")refresh();});
    const rotation=Notifications.addPushTokenListener(token=>refresh(token));
    const timer=setInterval(()=>{if(AppState.currentState==="active")refresh();},6*3600_000);
    return ()=>{active=false;foreground.remove();rotation.remove();clearInterval(timer);};
  },[boot,client,userId,selected]);
}
