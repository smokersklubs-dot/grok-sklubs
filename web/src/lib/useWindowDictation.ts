import {useCallback,useEffect,useRef,useState} from 'react';
import type {DictationState} from './dictation';
import {canWindowDictate,startWindowCapture,windowCapability,type WindowCapture} from './dictationWindow';
import {t} from '../i18n';
/** Single capability-gated dictation path. Legacy module kept only for migration tests. */
export function useWindowDictation(bot:string,lang:string,onText:(s:string)=>void,onError:(s:string)=>void,onUnavailable:()=>void){

  const [available,setAvailable]=useState(false),[active,setActive]=useState(false),[state,setState]=useState<DictationState>('idle'),[preview,setPreview]=useState(''),[incomplete,setIncomplete]=useState(false);
  const callbacks=useRef({onText,onError});callbacks.current={onText,onError};
  const run=useRef<{abort:AbortController;ctx:AudioContext;capture?:WindowCapture;stopAsked:boolean}|null>(null);
  const cancel=useCallback(()=>{const r=run.current;run.current=null;r?.abort.abort();r?.capture?.cancel();if(r)void r.ctx.close().catch(()=>undefined);setState('idle');setActive(false);setPreview('');setIncomplete(false);},[]);
  useEffect(()=>{const c=new AbortController();setAvailable(false);if(canWindowDictate())void windowCapability(bot,lang,c.signal).then(s=>{if(!c.signal.aborted)setAvailable(s.available&&s.mode==='windowed'&&s.sampleRate===16000&&s.maxWindowSeconds>=60);},()=>undefined);return()=>{c.abort();cancel();};},[bot,lang,cancel]);
  const start=()=>{
    if(!available){onUnavailable();return;}
    if(run.current)return;
    const ctx=new AudioContext();void ctx.resume().catch(()=>undefined);
    const r={abort:new AbortController(),ctx,stopAsked:false,capture:undefined as WindowCapture|undefined};run.current=r;
    setActive(true);setState('recording');setPreview('');setIncomplete(false);
    const live=()=>run.current===r&&!r.abort.signal.aborted;
    void startWindowCapture({bot,language:lang,ctx,
      onPreview:s=>{if(live())setPreview(s);},
      onFinal:s=>{if(!live())return;run.current=null;setState('idle');setActive(false);setPreview('');if(s)callbacks.current.onText(s);},
      onError:()=>{if(!live())return;run.current=null;setState('idle');setActive(false);setIncomplete(true);callbacks.current.onError(t('dictation.incomplete'));},
      onLimit:()=>{if(live()){setState('transcribing');callbacks.current.onError(t('dictation.limit'));}}
    },r.abort.signal).then(c=>{if(!live()){c.cancel();return;}r.capture=c;if(r.stopAsked)void c.stop();},()=>{if(!live())return;cancel();callbacks.current.onError(t('composer.micFailed'));});
  };
  const stop=()=>{const r=run.current;if(!r)return;r.stopAsked=true;setState('transcribing');void r.capture?.stop();};
  return {state:active?state:'idle' as DictationState,start,stop,cancel,preview,incomplete,windowed:available,
    keep:()=>{if(preview)callbacks.current.onText(preview);setPreview('');setIncomplete(false);}};
}
