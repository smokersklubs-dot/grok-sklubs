import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store';
import { readVoiceSample } from '../../lib/voiceLevel';
import { useReducedMotion } from '../../lib/useReducedMotion';
import type { VoiceSignal } from '../companion3d/live-state.mjs';
import type { PlushSelection } from './catalog.mjs';
import { PlushPortrait } from './PlushPortrait';
import { BoulePilot, type PilotStatus } from '../plush3d/BoulePilot';

/** Reuses the existing active bot's audio level; never opens a microphone or starts playback. */
export function PlushLivePortrait({botId,selection,state,label,onSignal,pilot=false,onPilotStatus}:{
  botId:string;selection:PlushSelection;state:string;label:string;onSignal:(signal:VoiceSignal)=>void;
  pilot?:boolean;onPilotStatus?:(status:PilotStatus)=>void;
}) {
  const [level,setLevel]=useState(0),host=useRef<HTMLDivElement>(null);
  const reduced=useReducedMotion();
  useEffect(()=>{
    let raf=0,last=0,visible=true,signal:VoiceSignal='none',lastLevel=0;
    setLevel(0);onSignal('none');
    const reset=()=>{if(lastLevel){lastLevel=0;setLevel(0);}if(signal!=='none'){signal='none';onSignal('none');}};
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting;if(!visible)reset();
    });
    if(host.current)observer?.observe(host.current);
    const tick=(now:number)=>{
      if(now-last>=100){
        last=now;
        const current=useStore.getState(),call=current.call;
        const own=state==='speaking'&&visible&&!document.hidden&&call?.botId===botId&&call.status==='live'&&call.speaking&&!current.live[botId]?.awaiting;
        if(own){
          let sample:ReturnType<typeof readVoiceSample>={kind:'none',level:0};
          try{sample=readVoiceSample();}
          catch{reset();} // An unavailable analyser must not stop subsequent reads.
          const nextLevel=reduced?0:Math.min(1,Math.max(0,Number.isFinite(sample.level)?sample.level:0));
          if(Math.abs(nextLevel-lastLevel)>.005){lastLevel=nextLevel;setLevel(nextLevel);}
          if(sample.kind!==signal){signal=sample.kind;onSignal(signal);}
        }else reset();
      }
      raf=requestAnimationFrame(tick);
    };
    if(state==='speaking')raf=requestAnimationFrame(tick);
    return()=>{cancelAnimationFrame(raf);observer?.disconnect();onSignal('none');};
  },[botId,state,reduced,onSignal]);
  return <div ref={host} className="plush-live-portrait">{pilot&&selection.shapeId==='01'?
    <BoulePilot colorId={selection.colorId} state={state} level={level} label={label} onStatus={onPilotStatus} asset="glb"/>:
    <PlushPortrait selection={selection} state={state} level={level} reducedMotion={reduced} label={label}/>}</div>;
}
