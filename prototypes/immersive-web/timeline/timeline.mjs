import {validateScene,frameAt} from '../scene.mjs';
const ranges={x:[-1,1],y:[-1,1],opacity:[0,1],rotation:[-360,360],scale:[.1,4]};
const eases={linear:t=>t,in:t=>t*t,out:t=>1-(1-t)**2,inOut:t=>t<.5?2*t*t:1-2*(1-t)**2,hold:t=>t===1?1:0};
const num=(n,a,b)=>typeof n==='number'&&Number.isFinite(n)&&n>=a&&n<=b;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fail=s=>{throw new TypeError(s);};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function validateTimeline(input,sceneInput){
  const scene=validateScene(sceneInput),ids=new Set(scene.layers.map(l=>l.id));
  if(!obj(input)||input.version!==1||!num(input.duration,.1,120)||!['scroll','time'].includes(input.trigger)||!Array.isArray(input.tracks)||input.tracks.length>320)fail('Invalid timeline');
  const seen=new Set();
  const tracks=input.tracks.map(t=>{
    if(!obj(t)||!ids.has(t.layer)||!Object.hasOwn(ranges,t.property)||!Array.isArray(t.keys)||t.keys.length<1||t.keys.length>128)fail('Invalid track');
    const id=t.layer+':'+t.property;if(seen.has(id))fail('Duplicate track');seen.add(id);
    let last=-1;const keys=t.keys.map(k=>{
      if(!obj(k)||!num(k.time,0,input.duration)||k.time<=last||!num(k.value,...ranges[t.property])||!Object.hasOwn(eases,k.ease))fail('Invalid keyframe');
      last=k.time;return {time:k.time,value:k.value,ease:k.ease};
    });return {layer:t.layer,property:t.property,keys};
  });return {version:1,duration:input.duration,trigger:input.trigger,tracks};
}
export function valueAt(keys,time){
  if(!Number.isFinite(time))fail('Invalid time');
  if(time<=keys[0].time)return keys[0].value;
  for(let i=1;i<keys.length;i++){const a=keys[i-1],b=keys[i];if(time<=b.time){const p=eases[b.ease]((time-a.time)/(b.time-a.time));return a.value+(b.value-a.value)*p;}}
  return keys.at(-1).value;
}
export function sample(sceneInput,timelineInput,time,{reducedMotion=false}={}){
  const scene=validateScene(sceneInput),timeline=validateTimeline(timelineInput,scene);
  if(!Number.isFinite(time))fail('Invalid time');
  const at=reducedMotion?0:clamp(time,0,timeline.duration);
  const frames=frameAt(scene,at/timeline.duration).map(f=>({...f,x:f.x/100,y:f.y/100,rotation:0,scale:1}));
  const byId=new Map(frames.map(f=>[f.id,f]));
  for(const t of timeline.tracks)byId.get(t.layer)[t.property]=valueAt(t.keys,at);
  return frames;
}
export function scrollTime(progress,duration){if(!Number.isFinite(progress)||!num(duration,.1,600))fail('Invalid scroll time');return clamp(progress,0,1)*duration;}
export function upsertKey(input,scene,layer,property,key){
  const t=validateTimeline(input,scene),tracks=t.tracks.slice();let i=tracks.findIndex(x=>x.layer===layer&&x.property===property);
  if(i<0){i=tracks.length;tracks.push({layer,property,keys:[]});}
  tracks[i]={...tracks[i],keys:[...tracks[i].keys.filter(k=>k.time!==key.time),key].sort((a,b)=>a.time-b.time)};
  return validateTimeline({...t,tracks},scene);
}
export function validateSequence(input){
  if(!obj(input)||input.version!==1||!Array.isArray(input.clips)||input.clips.length<1||input.clips.length>24)fail('Invalid sequence');
  let length=0;
  const clips=input.clips.map((c,i)=>{
    if(!obj(c))fail('Invalid clip');const scene=validateScene(c.scene),timeline=validateTimeline(c.timeline,scene);
    if(!num(c.overlap,0,timeline.duration/2)||(!i&&c.overlap!==0)||(i&&c.overlap>input.clips[i-1].timeline.duration/2))fail('Invalid overlap');
    const start=length-c.overlap;length=start+timeline.duration;return {scene,timeline,overlap:c.overlap,start,end:length};
  });if(length>600)fail('Sequence too long');return {version:1,clips,duration:length};
}
export function sequenceAt(input,time,{reducedMotion=false}={}){
  const seq=validateSequence(input);if(!Number.isFinite(time))fail('Invalid time');const t=reducedMotion?0:clamp(time,0,seq.duration);
  const active=seq.clips.map((c,i)=>({c,i})).filter(({c,i})=>t>=c.start&&(t<c.end||(i===seq.clips.length-1&&t===c.end)));
  const p=active.length===2?(t-active[1].c.start)/active[1].c.overlap:1;
  return active.map(({c,i},j)=>({index:i,weight:active.length===2?(j?p:1-p):1,frames:sample(c.scene,c.timeline,t-c.start,{reducedMotion})}));
}
export function saveProject(scene,timeline){const s=validateScene(scene);return JSON.stringify({version:1,scene:s,timeline:validateTimeline(timeline,s)},null,2);}
export function loadProject(text){if(typeof text!=='string'||text.length>2_000_000)fail('Project too large');const p=JSON.parse(text);if(!obj(p)||p.version!==1)fail('Invalid project');const scene=validateScene(p.scene);return {version:1,scene,timeline:validateTimeline(p.timeline,scene)};}
