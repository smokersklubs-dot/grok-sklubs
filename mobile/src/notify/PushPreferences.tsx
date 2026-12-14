import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { Switch, Text, View } from "react-native";
import { useStore } from "../state/store";
import { useT, errText, type Key } from "../i18n";
import { Button, Card, ErrorNote, Field, Loading, Row, SectionTitle } from "../components/ui";
import { useTheme } from "../theme";
import type { PushSettings, PushKind } from "../../../server/src/shared";

const KINDS: readonly PushKind[]=["needs","gem","reply","routine","computer","nudge","announce"];
const HHMM=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
type Patch={kinds?:Partial<PushSettings["kinds"]>;quiet?:Partial<PushSettings["quiet"]>};

/** Edits the existing account-wide rules. No local copy becomes an independent source of truth. */
export function PushPreferences() {
  const {c}=useTheme(),t=useT();
  const client=useStore(s=>s.client),user=useStore(s=>s.user?.id);
  const [settings,setSettings]=useState<PushSettings|null>(null);
  const [draft,setDraft]=useState({start:"22:00",end:"07:00",timezone:"UTC"});
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const seq=useRef(0),focused=useRef(false),writing=useRef(false);
  const current=useCallback(()=>focused.current && !!client && !!user && useStore.getState().boot==="ready" &&
    useStore.getState().client===client && useStore.getState().user?.id===user,[client,user]);
  const load=useCallback(async()=>{
    if(!client || !current())return;
    const id=++seq.current;
    try {
      const result=await client.get<{settings:PushSettings}>("/push");
      if(!current() || seq.current!==id)return;
      setSettings(result.settings);setDraft(result.settings.quiet);setError(null);
    }catch(e){if(current() && seq.current===id)setError(errText(e));}
  },[client,current]);
  useFocusEffect(useCallback(()=>{
    focused.current=true;writing.current=false;setSettings(null);setBusy(false);setError(null);
    void load();
    return ()=>{focused.current=false;seq.current++;};
  },[load]));
  const save=async(patch:Patch)=>{
    if(!client || !current() || writing.current)return;
    const id=++seq.current;
    writing.current=true;setBusy(true);setError(null);
    try {
      const result=await client.request<{settings:PushSettings}>("PUT","/push/settings",patch);
      if(!current() || seq.current!==id)return;
      setSettings(result.settings);
      if(patch.quiet)setDraft(result.settings.quiet);
    }catch(e){if(current() && seq.current===id)setError(errText(e));}
    finally{if(current() && seq.current===id){writing.current=false;setBusy(false);}}
  };
  const valid=HHMM.test(draft.start)&&HHMM.test(draft.end)&&!!draft.timezone.trim()&&draft.timezone.length<=100;
  const dirty=!!settings&&(draft.start!==settings.quiet.start||draft.end!==settings.quiet.end||draft.timezone!==settings.quiet.timezone);
  return <>
    <SectionTitle>{t("notify.prefs.title")}</SectionTitle>
    <Card style={{padding:0}}>
      <View style={{padding:12,gap:8}}>
        <Text style={{color:c.text2,fontSize:13}}>{t("notify.prefs.hint")}</Text>
        <ErrorNote>{error}</ErrorNote>
        {!settings && (error ? <Button variant="ghost" label={t("notify.prefs.reload")} onPress={()=>void load()} /> : <Loading />)}
      </View>
      {settings && <>
        {KINDS.map(kind=><Row key={kind} title={t(("notify.prefs."+kind) as Key)}
          right={<Switch value={settings.kinds[kind]} disabled={busy} accessibilityLabel={t(("notify.prefs."+kind) as Key)}
            onValueChange={on=>void save({kinds:{[kind]:on}})} />} />)}
        <Row title={t("notify.history.quiet")} right={<Switch value={settings.quiet.enabled} disabled={busy}
          accessibilityLabel={t("notify.history.quiet")} onValueChange={on=>void save({quiet:{enabled:on}})} />} />
        <View style={{padding:12,gap:10}}>
          <Field label={t("notify.prefs.start")} value={draft.start} editable={!busy} placeholder="22:00" maxLength={5} onChangeText={start=>setDraft(p=>({...p,start}))} />
          <Field label={t("notify.prefs.end")} value={draft.end} editable={!busy} placeholder="07:00" maxLength={5} onChangeText={end=>setDraft(p=>({...p,end}))} />
          <Field label={t("notify.prefs.timezone")} value={draft.timezone} editable={!busy} autoCapitalize="none" autoCorrect={false} maxLength={100} onChangeText={timezone=>setDraft(p=>({...p,timezone}))} />
          <Button variant="ghost" label={t("notify.prefs.deviceZone")} disabled={busy} onPress={()=>{
            try {const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;if(zone)setDraft(p=>({...p,timezone:zone}));}catch{/* no timezone */}
          }} />
          <Button label={t("notify.prefs.save")} busy={busy} disabled={!valid||!dirty}
            onPress={()=>void save({quiet:{start:draft.start,end:draft.end,timezone:draft.timezone.trim()}})} />
        </View>
      </>}
    </Card>
  </>;
}
