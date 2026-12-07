// Pure presentation adapter. Never an authorization or task-completion decision.
const KNOWN=new Set(['idle','thinking','working','waiting','speaking','happy','sleeping','listening','euphoric']);
export function resolveLiveFrame({botId,baseState,awaiting=false,running=false,activityKind,call=null,now=Date.now(),readVoice}){
 const own=!!botId&&call?.botId===botId;
 const live=own&&call.status==='live';
 const base=KNOWN.has(baseState)?baseState:'idle';
 let state=base;
 if(awaiting||base==='waiting')state='waiting';
 else if(own&&call.status==='error')state='error';
 else if(live&&!call.speaking&&Number.isFinite(call.bargedAt)&&now>=call.bargedAt&&now-call.bargedAt<1200)state='interrupted';
 else if(live&&call.speaking)state='speaking';
 else if(base==='speaking')state='idle'; // stale or different call
 else if(base==='working'&&running&&['searching','reading','browsing','shell'].includes(activityKind))state=activityKind;
 const rendererState=state==='happy'||state==='euphoric'?'success':state==='shell'?'coding':['reading','browsing'].includes(state)?'searching':state;
 let level=0,signal='none';
 if(state==='speaking'&&live&&typeof readVoice==='function'){
  let sample;try{sample=readVoice();}catch{sample=null;}
  if(sample&&['measured','estimated'].includes(sample.kind)&&Number.isFinite(sample.level)){
   level=Math.max(0,Math.min(1,sample.level));signal=sample.kind;
  }
 }
 return {state,rendererState,level,signal};
}
