import { useState } from "react";
import { Alert, Switch, Text, View } from "react-native";
import { useStore } from "../state/store";
import { usePrefs } from "../state/prefs";
import { liveDisable } from "../live";
import { useT, errText } from "../i18n";
import { Button, Card, ErrorNote, Row, SectionTitle } from "../components/ui";
import { useTheme } from "../theme";
import { clearNativeAlerts, setBackgroundCheck } from "./index";
import { nativePushBuilt, setNativePushEnabled } from "./nativePush";
import { useRemotePushStatus } from "./useNativePush";

export function NativePushSettings() {
  const t=useT(), {c}=useTheme();
  const client=useStore(s=>s.client);
  const userId=useStore(s=>s.user?.id);
  const selected=usePrefs(p=>p.nativeNotify);
  const notify=usePrefs(p=>p.notify);
  const remote=useRemotePushStatus();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [testResult,setTestResult]=useState<string|null>(null);
  const current=()=>useStore.getState().boot==="ready" && useStore.getState().client===client && useStore.getState().user?.id===userId;
  const toggle=async(on:boolean)=>{
    if (!client || !current() || busy) return;
    setBusy(true);setError(null);setTestResult(null);
    try {
      const status=await setNativePushEnabled(client,on);
      if (!current()) return;
      if (on && (!status.available || !status.registered || !status.enabled)) {setError(t("notify.native.unavailable"));return;}
      if (!on && status.enabled) {setError(t("notify.native.error"));return;}
      if(on) {
        usePrefs.getState().set({nativeNotify:true,notify:true});
        liveDisable();
        await setBackgroundCheck(false);
      } else {
        usePrefs.getState().set({nativeNotify:false});
        await clearNativeAlerts();
        await setBackgroundCheck(usePrefs.getState().notify);
      }
      useRemotePushStatus.setState({status,failed:false});
    } catch (e) {if(current())setError(errText(e));}
    finally {if(current())setBusy(false);}
  };
  const test=async()=>{
    if(!client || !current() || busy)return;
    setBusy(true);setError(null);setTestResult(null);
    try {
      const result=await client.post<{sent:number}>("/push/test");
      if(current())setTestResult(t("notify.native.testResult",{n:result.sent}));
    } catch(e){if(current())setError(errText(e));}
    finally {if(current())setBusy(false);}
  };
  if(!nativePushBuilt)return null;
  const status=remote.status;
  const subtitle=selected ? remote.failed ? t("notify.native.error") :
    status && (!status.available || !status.enabled) ? t("notify.native.inactive") :
    status?.registered && status.enabled ? t("notify.native.registered") : t("notify.native.checking") : t("notify.native.hint");
  return <>
    <SectionTitle>{t("notify.native.title")}</SectionTitle>
    <Card style={{padding:0}}>
      <Row title={t("notify.native.title")} subtitle={subtitle}
        right={<Switch value={selected} disabled={busy || !client} accessibilityLabel={t("notify.native.title")} onValueChange={on=>void toggle(on)} />} />
      <View style={{padding:12,gap:8}}>
        <Text style={{color:c.text2,fontSize:13}}>{t("notify.native.privacy")}</Text>
        {selected && (remote.failed || (status && (!status.registered || !status.enabled))) &&
          <Button variant="ghost" label={t("notify.native.reactivate")} disabled={busy} onPress={()=>void toggle(true)} />}
        {selected && notify && status?.enabled && status.available &&
          <Button variant="ghost" label={t("notify.native.test")} busy={busy} onPress={()=>Alert.alert(t("notify.native.test"),t("notify.native.testConfirm"),[
            {text:t("common.cancel"),style:"cancel"},{text:t("notify.native.test"),onPress:()=>void test()}
          ])} />}
        {testResult && <Text style={{color:c.text2}}>{testResult}</Text>}
        <ErrorNote>{error}</ErrorNote>
      </View>
    </Card>
  </>;
}
