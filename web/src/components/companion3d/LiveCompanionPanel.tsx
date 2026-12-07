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
  const t = useT();
  const baseState = useBotState(bot.id);
  const call = useStore(s => s.call?.botId===bot.id?s.call:null);
  const live = useStore(s => s.live[bot.id]);
  const awaiting = !!live?.awaiting;
  const reducedMotion = useReducedMotion();
  const [, tick] = useState(0);
  const [rendererStatus,setRendererStatus] = useState<"loading"|"ready"|"fallback">("loading");
  const [signal,setSignal] = useState<VoiceSignal>("none");
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({baseState,look:lookOf(bot),reducedMotion});
  latest.current = {baseState,look:lookOf(bot),reducedMotion};
  const frame = resolveLiveFrame({botId:bot.id,baseState,awaiting,running:live?.running,activityKind:live?.activity?.kind,call});
  useEffect(()=>{
    if(!call?.bargedAt)return;
    const remaining=1200-(Date.now()-call.bargedAt);
    if(remaining>0){const timer=window.setTimeout(()=>tick(n=>n+1),remaining+20);return()=>window.clearTimeout(timer);}
  },[call?.bargedAt]);
  useEffect(()=>{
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
  },[bot.id]);
  const stateText=frame.state==="error"?t("companion.error"):frame.state==="interrupted"?t("companion.interrupted"):frame.state==="searching"||frame.state==="reading"||frame.state==="browsing"||frame.state==="shell"?t(`activity.${frame.state}`):t(`character.state.${frame.state}`);
  const signalText=frame.state==="speaking"&&rendererStatus==="ready"?(signal==="measured"?t("companion.measured"):signal==="estimated"?t("companion.estimated"):t("companion.noSignal")):null;
  return <section className="companion-panel" aria-label={t("companion.title")} data-testid="live-companion" data-live-state={frame.state} data-renderer-status={rendererStatus}>
    <div className="companion-stage">
      <div ref={host} className="companion-canvas" aria-hidden="true" style={{visibility:rendererStatus==="ready"?"visible":"hidden"}} />
      {rendererStatus!=="ready"&&<div className="companion-fallback"><BotAvatar bot={bot} size={86} /></div>}
    </div>
    <div className="companion-copy">
      <strong>{bot.name}</strong>
      <span className="companion-caption">{t("companion.title")}</span>
      <span role="status" className="companion-state">{stateText}</span>
      {signalText&&<span className="companion-caption">{signalText}</span>}
      {rendererStatus==="loading"&&<span className="companion-caption">{t("common.loading")}</span>}
      {rendererStatus==="fallback"&&<span className="companion-caption" role="status">{t("companion.fallback")}</span>}
    </div>
    <button type="button" className="btn btn-small companion-close" onClick={onClose}>{t("common.close")}</button>
  </section>;
}
