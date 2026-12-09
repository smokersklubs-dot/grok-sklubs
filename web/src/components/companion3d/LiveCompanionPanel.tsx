import { useEffect, useRef, useState } from "react";
import { useStore } from "../../store";
import { useT } from "../../i18n";
import { DEFAULT_CHARACTER, type Bot } from "../../types";
import { useBotState } from "../../lib/botState";
import { readVoiceSample } from "../../lib/voiceLevel";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { colorOf } from "../../lib/colors";
import { validHex } from "../character/palette";
import { BotAvatar } from "../Avatar";
import { resolveLiveFrame, type VoiceSignal } from "./live-state.mjs";
import type { CompanionInput, CompanionLook } from "./renderer.mjs";
import { readCompanionProfile, writeCompanionProfile, clearCompanionProfile, MAX_PROFILE_BYTES, type CompanionProfile } from "./profile-storage.mjs";
import { COLLECTION, collectionProfileJson } from "../../../../tools/character-lab/src/collection.mjs";
import { usePlushSelection } from "../plush/usePlushSelection";
import { PlushLivePortrait } from "../plush/PlushLivePortrait";
import { PlushCollectionDialog } from "../plush/PlushCollectionDialog";
import "./companion.css";

function lookOf(bot: Bot): CompanionLook {
  const look = { ...DEFAULT_CHARACTER, ...bot.character };
  const shape = ({ circle:"pebble", egg:"seed", mochi:"pebble", squircle:"cube", bean:"seed", clover:"cloud", pill:"seed", diamond:"star", cat:"cloud", bear:"pebble", hexagon:"cube", octagon:"cube", shield:"pebble", arch:"cloud", triangle:"drop" } as Record<string,string>)[bot.shape] ?? bot.shape;
  const eyeStyle = ({ googly:"round", dot:"small", sleepy:"wide", visor:"wide" } as Record<string,string>)[look.eyes] ?? look.eyes;
  const accessory = ({ headset:"headphones", antenna:"sprout", bow:"none", cap:"none" } as Record<string,string>)[look.accessory] ?? look.accessory;
  return { shape, color: validHex(look.customColor) ?? validHex(colorOf(bot.color).bg) ?? "#17181b",
    eyeStyle, accessory, energy: Number.isFinite(look.intensity) ? Math.min(1,Math.max(0,look.intensity)) : .6,
    follow:look.followCursor, blink:look.blink, still:look.idle==="still" };
}

/** A single opt-in companion for the selected chat. Does not replace sidebar avatars or change the bot profile. */
export function LiveCompanionPanel({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const accountId = useStore(s => s.user?.id ?? null);
  return <CompanionPanel key={JSON.stringify([accountId,bot.id])} bot={bot} accountId={accountId} onClose={onClose}/>;
}
type ProfileNotice = "saved" | "reset" | "invalid" | "storageError" | null;
function initialProfile(accountId: string|null, botId: string): {profile: CompanionProfile|null; notice: ProfileNotice} {
  if(!accountId)return {profile:null,notice:null};
  try{return {profile:readCompanionProfile(localStorage,accountId,botId),notice:null};}
  catch{return {profile:null,notice:"storageError"};}
}
function CompanionPanel({ bot, accountId, onClose }: { bot: Bot; accountId: string|null; onClose: () => void }) {
  const t = useT();
  const baseState = useBotState(bot.id);
  const call = useStore(s => s.call?.botId===bot.id?s.call:null);
  const live = useStore(s => s.live[bot.id]);
  const awaiting = !!live?.awaiting;
  const reducedMotion = useReducedMotion();
  const [, tick] = useState(0);
  const [rendererStatus,setRendererStatus] = useState<"loading"|"ready"|"fallback">("loading");
  const [signal,setSignal] = useState<VoiceSignal>("none");
  const [custom,setCustom] = useState(()=>initialProfile(accountId,bot.id));
  const [expanded,setExpanded] = useState(false);
  const [collectionId,setCollectionId] = useState("");
  const plush=usePlushSelection(accountId,bot.id);
  const french=useStore(s=>s.locale)==="fr";
  const illustrated=!!plush.active;
  const [pilotEnabled,setPilotEnabled]=useState(false);
  const pilotActive=pilotEnabled&&plush.active?.shapeId==="01";
  const request = useRef(0);
  useEffect(()=>()=>{request.current++;},[]);
  const importProfile = async (file: File) => {
    if(!accountId)return;
    const generation=++request.current;
    try{
      if(file.size>MAX_PROFILE_BYTES)throw Error("Profile too large");
      const json=await file.text();
      if(generation!==request.current)return;
      const profile=writeCompanionProfile(localStorage,accountId,bot.id,json);
      setCustom({profile,notice:"saved"});
    }catch{if(generation===request.current)setCustom(previous=>({...previous,notice:"invalid"}));}
  };
  const applyCollection = () => {
    if(!accountId||!collectionId)return;
    request.current++;
    try{const profile=writeCompanionProfile(localStorage,accountId,bot.id,collectionProfileJson(collectionId));setCustom({profile,notice:"saved"});}
    catch{setCustom(previous=>({...previous,notice:"storageError"}));}
  };
  const resetProfile = () => {
    if(!accountId)return;
    request.current++;
    try{clearCompanionProfile(localStorage,accountId,bot.id);setCustom({profile:null,notice:"reset"});}
    catch{setCustom(previous=>({...previous,notice:"storageError"}));}
  };
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({baseState,look:lookOf(bot),reducedMotion,profile:custom.profile});
  latest.current = {baseState,look:lookOf(bot),reducedMotion,profile:custom.profile};
  const frame = resolveLiveFrame({botId:bot.id,baseState,awaiting,running:live?.running,activityKind:live?.activity?.kind,call});
  useEffect(()=>{
    if(!call?.bargedAt)return;
    const remaining=1200-(Date.now()-call.bargedAt);
    if(remaining>0){const timer=window.setTimeout(()=>tick(n=>n+1),remaining+20);return()=>window.clearTimeout(timer);}
  },[call?.bargedAt]);
  useEffect(()=>{
    if(illustrated){setSignal("none");return;}
    let cancelled=false, instance:{dispose:()=>void}|undefined;
    setRendererStatus("loading");setSignal("none");
    const fail=()=>{if(!cancelled){setRendererStatus("fallback");setSignal("none");}};
    void import("./renderer.mjs").then(({createCompanionRenderer})=>{
      if(cancelled||!host.current)return;
      const read=():CompanionInput=>{
        const current=useStore.getState();
        return {...latest.current,frame:resolveLiveFrame({botId:bot.id,baseState:latest.current.baseState,
          awaiting:!!current.live[bot.id]?.awaiting,running:current.live[bot.id]?.running,activityKind:current.live[bot.id]?.activity?.kind,call:current.call,readVoice:readVoiceSample})};
      };
      instance=createCompanionRenderer(host.current,{read,onFrame:f=>{if(!cancelled){setRendererStatus("ready");setSignal(f.signal);}},onFailure:fail});
    }).catch(fail);
    return()=>{cancelled=true;instance?.dispose();};
  },[bot.id,illustrated]);
  const stateText=frame.state==="error"?t("companion.error"):frame.state==="interrupted"?t("companion.interrupted"):frame.state==="searching"||frame.state==="reading"||frame.state==="browsing"||frame.state==="shell"?t(`activity.${frame.state}`):t(`character.state.${frame.state}`);
  const signalText=frame.state==="speaking"&&(illustrated||rendererStatus==="ready")?(signal==="measured"?t("companion.measured"):signal==="estimated"?t("companion.estimated"):t("companion.noSignal")):null;
  return <section className={`companion-panel${expanded?" is-expanded":""}${illustrated?" is-illustrated":""}${pilotActive?" is-plush-pilot":""}`} aria-label={t(illustrated?"plush.title":"companion.title")} data-testid="live-companion" data-live-state={frame.state} data-renderer-mode={pilotActive?"plush3d":illustrated?"illustrated":"3d"} data-renderer-status={illustrated&&!pilotActive?"illustrated":rendererStatus} data-custom-profile={custom.profile?"yes":"no"}>
    <div className="companion-stage">
      <div ref={host} className="companion-canvas" aria-hidden="true" style={{visibility:!illustrated&&rendererStatus==="ready"?"visible":"hidden"}} />
      {plush.active?<PlushLivePortrait botId={bot.id} selection={plush.active} state={frame.state} label={bot.name} onSignal={setSignal} pilot={pilotActive} onPilotStatus={setRendererStatus}/>:
        rendererStatus!=="ready"&&<div className="companion-fallback"><BotAvatar bot={bot} size={86} /></div>}
    </div>
    <div className="companion-copy">
      <strong>{bot.name}</strong>
      <span className="companion-caption">{t(pilotActive?"plush3d.label":illustrated?"plush.mode":"companion.title")}</span>
      <span role="status" className="companion-state">{stateText}</span>
      {signalText&&<span className="companion-caption">{signalText}</span>}
      {!illustrated&&rendererStatus==="loading"&&<span className="companion-caption">{t("common.loading")}</span>}
      {!illustrated&&rendererStatus==="fallback"&&<span className="companion-caption" role="status">{t("companion.fallback")}</span>}
      {plush.notice&&<span className="companion-caption" role="status">{t(`plush.${plush.notice}`)}</span>}
    </div>
    <div className="companion-actions">
      <button type="button" className="btn btn-small" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{t(expanded?"companion.compact":"companion.expand")}</button>
      {accountId&&<button type="button" className="btn btn-small" disabled={plush.syncBusy} onClick={plush.openPicker} data-testid="plush-open">{t("plush.open")}</button>}
      <button type="button" className="btn btn-small companion-close" onClick={onClose}>{t("common.close")}</button>
    </div>
    {accountId&&!bot.access&&<div className="companion-plush-settings">
      <button type="button" className="btn btn-small" disabled={plush.syncBusy||plush.open} onClick={()=>void plush.sync('save')}>{french?'Sauvegarder sur le compte':'Save to account'}</button>
      <button type="button" className="btn btn-small" disabled={plush.syncBusy||plush.open} onClick={()=>void plush.sync('restore')}>{french?'Restaurer depuis le compte':'Restore from account'}</button>
      <span className="companion-caption">{french?'Synchronisation volontaire du portrait uniquement.':'Optional sync of the portrait only.'}</span>
      {plush.syncNotice&&<span role="status" className="companion-caption">{french?({saved:'Sauvegardé sur le compte.',restored:'Choix restauré.',empty:'Aucun choix sauvegardé.'}[plush.syncNotice]):({saved:'Saved to account.',restored:'Selection restored.',empty:'No saved selection.'}[plush.syncNotice])}</span>}
      {plush.syncError&&<span role="alert" className="companion-caption">{plush.syncError}</span>}
    </div>}
    {illustrated&&<div className="companion-plush-settings">
      {plush.active?.shapeId==="01"&&<button type="button" className="btn btn-small" aria-pressed={pilotActive}
        onClick={()=>setPilotEnabled(value=>!value)} data-testid="plush-pilot-toggle">{t(pilotActive?"plush3d.return":"plush3d.open")}</button>}
      <button type="button" className="btn btn-small" disabled={plush.syncBusy} onClick={plush.clear} data-testid="plush-back-3d">{t("plush.backTo3d")}</button><span className="companion-caption">{t("plush.localOnly")}</span></div>}
    {accountId&&!illustrated&&<details className="companion-settings">
      <summary>{t("companion.profile")}{custom.profile&&<span className="companion-caption"> · {t("companion.custom")}</span>}</summary>
      <div className="companion-collection"><label>{t("companion.collection")}<select className="input" value={collectionId} onChange={event=>setCollectionId(event.target.value)}><option value="">{t("companion.chooseDesign")}</option>{COLLECTION.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label><button type="button" className="btn btn-small" disabled={!collectionId} onClick={applyCollection}>{t("companion.applyDesign")}</button></div>
      <label className="companion-file">{t("companion.import")}<input type="file" accept=".json,application/json" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void importProfile(file);}} /></label>
      <div className="companion-profile-row">
        <button type="button" className="btn btn-small" onClick={resetProfile}>{t("companion.resetProfile")}</button>
        <span className="companion-caption">{t("companion.localOnly")}</span>
      </div>
      {custom.notice&&<span role="status" className="companion-caption">{t(`companion.profile.${custom.notice}`)}</span>}
    </details>}
    {accountId&&plush.open&&<PlushCollectionDialog value={plush.draft} active={plush.active} notice={plush.notice}
      onChange={plush.setDraft} onApply={plush.apply} onClose={()=>plush.setOpen(false)}/>}
  </section>;
}
