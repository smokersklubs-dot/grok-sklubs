import {validateSequence,sequenceAt,scrollTime} from './timeline.mjs';
const $=id=>document.getElementById(id),reduce=matchMedia('(prefers-reduced-motion: reduce)');
try{
  const response=await fetch('./project.json');if(!response.ok)throw Error('Project unavailable');
  const sequence=validateSequence(await response.json()),trigger=sequence.clips[0].timeline.trigger;
  document.body.dataset.trigger=trigger;
  const allowed=new Set(['assets/far.svg','assets/mid.svg','assets/near.svg']);
  const groups=sequence.clips.map((clip,i)=>{
    const group=document.createElement('div');group.className='clip';group.style.zIndex=String(i);group.hidden=true;
    const layers=new Map();for(const layer of clip.scene.layers){if(!allowed.has(layer.asset))throw Error('Unknown asset');const img=document.createElement('img');img.className='plane';img.alt='';img.src=layer.asset;img.style.zIndex=layer.z;group.append(img);layers.set(layer.id,img);}
    $('planes').append(group);return {group,layers};
  });
  let time=0,raf=0,started=0,origin=0,manual=false;
  function stop(){if(raf)cancelAnimationFrame(raf);raf=0;}
  function render(t){time=Math.max(0,Math.min(sequence.duration,t));const active=sequenceAt(sequence,time,{reducedMotion:reduce.matches});
    groups.forEach(g=>g.group.hidden=true);active.forEach((f,i)=>{const g=groups[f.index];g.group.hidden=false;g.group.style.opacity=String(i===0?1:f.weight);for(const l of f.frames){const img=g.layers.get(l.id);img.style.opacity=l.opacity;img.style.transformOrigin=l.originX+'% '+l.originY+'%';img.style.transform='translate('+l.x*100+'%, '+l.y*100+'%) rotate('+l.rotation+'deg) scale('+l.scale+')';}});
    $('time').value=String(time/sequence.duration);$('status').textContent=(reduce.matches?'Mouvement réduit · ':'')+time.toFixed(2)+' / '+sequence.duration.toFixed(2)+' s';}
  function tick(now){render(origin+(now-started)/1000);raf=time<sequence.duration&&!reduce.matches?requestAnimationFrame(tick):0;}
  $('play').onclick=()=>{stop();if(reduce.matches)return;manual=true;if(time>=sequence.duration)time=0;origin=time;started=performance.now();raf=requestAnimationFrame(tick);};
  $('pause').onclick=stop;$('time').oninput=()=>{stop();manual=true;render(Number($('time').value)*sequence.duration);};
  function scroll(){if(trigger!=='scroll')return;stop();manual=false;const el=$('journey');render(scrollTime(-el.getBoundingClientRect().top/Math.max(1,el.offsetHeight-innerHeight),sequence.duration));}
  addEventListener('scroll',scroll,{passive:true});addEventListener('resize',()=>{if(!manual)scroll();});reduce.addEventListener('change',()=>{stop();render(time);});render(0);
}catch(e){$('status').textContent='Aperçu indisponible : '+e.message;}
