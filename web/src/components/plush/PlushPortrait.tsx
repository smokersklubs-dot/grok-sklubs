import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useT } from '../../i18n';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { getPlushSprite, type PlushSelection } from './catalog.mjs';
import './portrait.css';

export interface PlushPortraitProps {
  selection:PlushSelection; state?:string; reducedMotion?:boolean; className?:string;
  label?:string; decorative?:boolean; level?:number;
}
/** An illustrated portrait, not a 3D model or facial/lip animation. No microphone is opened. */
export function PlushPortrait({selection,state='idle',reducedMotion=false,className='',label,decorative=false,level=0}:PlushPortraitProps) {
  const t=useT(),systemReduced=useReducedMotion();
  const still=reducedMotion||systemReduced;
  const sprite=getPlushSprite(selection);
  // `meet` adds letterboxing; clip the atlas itself so adjacent sprites cannot appear there.
  const clipId=`plush-clip-${useId()}`;
  const [x,y,width,height]=sprite.viewBox.split(/\s+/).map(Number);
  const [failedSrc,setFailedSrc]=useState<string|null>(null);
  const [visible,setVisible]=useState(true);
  const [pageVisible,setPageVisible]=useState(()=>typeof document==='undefined'||!document.hidden);
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const update=()=>setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange',update);
    return()=>document.removeEventListener('visibilitychange',update);
  },[]);
  useEffect(()=>{
    if(!host.current||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{rootMargin:'30px'});
    observer.observe(host.current);return()=>observer.disconnect();
  },[]);
  const paused=still||!visible||!pageVisible;
  const voice=state==='speaking'&&!paused?Math.max(0,Math.min(1,Number.isFinite(level)?level:0)):0;
  const style={'--plush-voice-scale':1+voice*.045} as CSSProperties;
  return <div ref={host} className={`plush-portrait ${className}`} data-testid="plush-portrait" data-plush-shape={selection.shapeId}
    data-plush-color={selection.colorId} data-state={state} data-paused={paused?'true':'false'} data-voice-level={voice.toFixed(3)} style={style}>
    {failedSrc===sprite.src?<span className="plush-art-error" role={decorative?undefined:'status'}>{decorative?'…':t('plush.imageError')}</span>:
      <div className="plush-portrait-motion"><div className="plush-portrait-voice">
        <svg className="plush-portrait-art" viewBox={sprite.viewBox} preserveAspectRatio="xMidYMid meet"
          role={decorative?undefined:'img'} aria-label={decorative?undefined:label} aria-hidden={decorative||undefined} focusable="false">
          <defs><clipPath id={clipId} clipPathUnits="userSpaceOnUse"><rect x={x} y={y} width={width} height={height}/></clipPath></defs>
          <image href={`${import.meta.env.BASE_URL.replace(/\/$/,'')}${sprite.src}`} x="0" y="0" width="1086" height="1448"
            clipPath={`url(#${clipId})`} onError={()=>setFailedSrc(sprite.src)} />
        </svg>
      </div></div>}
  </div>;
}
