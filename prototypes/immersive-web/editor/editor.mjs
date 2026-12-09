import Konva from 'konva';
import {animate} from 'motion';
import {frameAt} from '../scene.mjs';
import {sample,saveProject,loadProject,validateTimeline,upsertKey} from '../timeline/timeline.mjs';
import {initialScene,history,editLayer,reorder,parseScene,endpoint} from './model.mjs';
const $=id=>document.getElementById(id);
let h=history(initialScene()); const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let selected='near',progress=0,player=null,stage=null,layer=null,nodes=new Map(),assets=new Map(),dragging=false,ready=false;
let cinematic=false,timeline={version:1,duration:4,trigger:'time',tracks:[]};
const status=message=>{$('status').textContent=message;};
function stop(){if(player){player.stop();player=null;}}
function getLayer(){return h.scene.layers.find(l=>l.id===selected);}
function render(){
  if(!stage||!ready||dragging)return;
  const s=h.scene;
  const frames=cinematic?sample(s,timeline,progress*timeline.duration):frameAt(s,progress).map(f=>({...f,x:f.x/100,y:f.y/100,rotation:0,scale:1}));
  for(const [index,f] of frames.entries()){
    const n=nodes.get(f.id);if(!n)continue;
    const ox=cinematic?f.originX*s.canvas.width/100:0,oy=cinematic?f.originY*s.canvas.height/100:0;
    n.setAttrs({x:f.x*s.canvas.width+ox,y:f.y*s.canvas.height+oy,offsetX:ox,offsetY:oy,width:s.canvas.width,height:s.canvas.height,opacity:f.opacity,rotation:f.rotation,scaleX:f.scale,scaleY:f.scale,draggable:!cinematic&&f.id===selected&&progress===1});
    n.zIndex(index);
  }
  layer.batchDraw();
  $('progress').value=String(progress);$('time').value=cinematic?(progress*timeline.duration).toFixed(2)+' s':Math.round(progress*100)+' %';
  if(cinematic){for(const rail of document.querySelectorAll('.track-playhead'))rail.style.left=progress*100+'%';for(const b of document.querySelectorAll('[data-key-time]'))b.setAttribute('aria-current',String(Math.abs(Number(b.dataset.keyTime)-progress*timeline.duration)<1e-8));}
}
function setProgress(p){progress=Math.max(0,Math.min(1,p));render();}
function refresh(){
  const s=h.scene;
  timeline=validateTimeline({...timeline,tracks:timeline.tracks.filter(t=>s.layers.some(l=>l.id===t.layer))},s);
  if(!s.layers.some(l=>l.id===selected))selected=s.layers.at(-1).id;
  $('layers').replaceChildren(...s.layers.slice().reverse().map(l=>{
    const b=document.createElement('button');b.textContent=l.id;b.setAttribute('aria-pressed',String(l.id===selected));b.onclick=()=>{stop();selected=l.id;refresh();};return b;
  }));
  const l=getLayer();$('opacity').value=l.opacity;$('x').value=l.travel.x;$('y').value=l.travel.y;
  $('undo').disabled=!h.canUndo;$('redo').disabled=!h.canRedo;
  $('up').disabled=s.layers.at(-1).id===selected;$('down').disabled=s.layers[0].id===selected;
  for(const id of ['opacity','x','y','up','down','undo','redo','end','import'])$(id).disabled=cinematic||$(id).disabled&&['up','down','undo','redo'].includes(id);
  $('track-controls').hidden=!cinematic;$('duration').value=timeline.duration;
  drawTracks();
  if(stage){const w=$('canvas').clientWidth,scale=Math.min(w/s.canvas.width,1000/s.canvas.height);stage.width(s.canvas.width*scale);stage.height(s.canvas.height*scale);stage.scale({x:scale,y:scale});$('canvas').style.aspectRatio='auto';$('canvas').style.height=Math.ceil(s.canvas.height*scale)+'px';}
  if(ready){
    for(const [id,n] of nodes){if(!s.layers.some(l=>l.id===id)){n.destroy();nodes.delete(id);}}
    for(const l of s.layers){
      let n=nodes.get(l.id);
      if(!n){n=new Konva.Image({id:l.id,listening:true});layer.add(n);nodes.set(l.id,n);
        n.on('dragstart',()=>{stop();dragging=true;});
        n.on('dragend',()=>{dragging=false;const c=h.scene.canvas;try{commit(editLayer(h.scene,l.id,{travel:endpoint(n.x(),n.y(),c.width,c.height)}));}catch(e){status(e.message);refresh();}});
      }
      n.image(assets.get(l.asset));n.listening(l.id===selected);
    }
  }
  render();
}
function keyTime(){const at=progress*timeline.duration;const track=timeline.tracks.find(t=>t.layer===selected&&t.property===$('key-property').value);const existing=track?.keys.find(k=>Math.abs(k.time-at)<1e-8);return existing?existing.time:Math.min(timeline.duration,Math.round(at*1e6)/1e6);}
function drawTracks(){
  const rows=timeline.tracks.map(t=>{const row=document.createElement('div');row.className='track-row';const label=document.createElement('span');label.textContent=t.layer+' / '+t.property;const rail=document.createElement('div');rail.className='track-rail';const head=document.createElement('i');head.className='track-playhead';rail.append(head);for(const k of t.keys){const b=document.createElement('button');b.textContent='◆';b.dataset.keyTime=k.time;b.title=k.time+' s · '+k.value;b.setAttribute('aria-label',t.layer+' '+t.property+' '+k.time+' s');b.style.left=k.time/timeline.duration*100+'%';b.onclick=()=>{stop();selected=t.layer;$('key-property').value=t.property;$('key-value').value=k.value;$('key-ease').value=k.ease;setProgress(k.time/timeline.duration);refresh();};rail.append(b);}row.append(label,rail);return row;});$('tracks').replaceChildren(...rows);
}
function downloadProject(text,name){const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('cinematic').onchange=()=>{stop();cinematic=$('cinematic').checked;refresh();};
$('duration').onchange=()=>safe(()=>{stop();const d=$('duration').valueAsNumber;timeline=validateTimeline({...timeline,duration:d,tracks:timeline.tracks.map(t=>({...t,keys:t.keys.map(k=>({...k,time:k.time*d/timeline.duration}))}))},h.scene);refresh();});
$('key-add').onclick=()=>safe(()=>{stop();timeline=upsertKey(timeline,h.scene,selected,$('key-property').value,{time:Math.min(timeline.duration,keyTime()),value:$('key-value').valueAsNumber,ease:$('key-ease').value});refresh();status('Image clé enregistrée.');});
$('key-remove').onclick=()=>safe(()=>{stop();timeline=validateTimeline({...timeline,tracks:timeline.tracks.map(t=>t.layer===selected&&t.property===$('key-property').value?{...t,keys:t.keys.filter(k=>Math.abs(k.time-keyTime())>=1e-8)}:t).filter(t=>t.keys.length)},h.scene);refresh();status('Image clé supprimée.');});
$('timeline-export').onclick=()=>safe(()=>downloadProject(saveProject(h.scene,timeline),'horizon.animated.json'));
$('timeline-import').onchange=async()=>{const f=$('timeline-import').files[0];if(!f)return;try{if(f.size>2000000)throw Error('Fichier trop volumineux');const p=loadProject(await f.text());const scene=parseScene(JSON.stringify(p.scene));const t=validateTimeline(p.timeline,scene);stop();h=history(scene);timeline=t;progress=0;refresh();status('Projet animé importé.');}catch(e){status(e.message);}finally{$('timeline-import').value='';}};
function commit(s){stop();h.commit(s);refresh();status('Projet modifié. Exporter JSON pour conserver les changements.');}
function safe(action){try{action();}catch(e){status(e.message);refresh();}}
for(const id of ['opacity','x','y'])$(id).addEventListener('change',()=>safe(()=>{
  const v=$(id).valueAsNumber,l=getLayer();commit(editLayer(h.scene,l.id,id==='opacity'?{opacity:v}:{travel:{...l.travel,[id]:v}}));
}));
$('up').onclick=()=>safe(()=>commit(reorder(h.scene,selected,1)));
$('down').onclick=()=>safe(()=>commit(reorder(h.scene,selected,-1)));
$('undo').onclick=()=>{stop();h.undo();refresh();};$('redo').onclick=()=>{stop();h.redo();refresh();};
$('progress').oninput=()=>{stop();setProgress(Number($('progress').value));};
$('end').onclick=()=>{stop();setProgress(1);status('Glisser le calque sélectionné ou modifier ses valeurs X/Y.');};
$('stop').onclick=stop;
$('play').onclick=()=>safe(()=>{stop();if(reduce.matches){status('Lecture automatique désactivée : mouvement réduit. Utiliser le curseur.');return;}setProgress(0);player=animate(0,1,{duration:cinematic?timeline.duration:4,ease:'linear',onUpdate:setProgress});});
reduce.addEventListener('change',()=>{if(reduce.matches)stop();});
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(h.scene,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='horizon.scene.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onchange=async()=>{const f=$('import').files[0];if(!f)return;try{if(f.size>100000)throw new Error('Fichier trop volumineux');const scene=parseScene(await f.text());timeline={version:1,duration:4,trigger:'time',tracks:[]};commit(scene);}catch(e){status(e.message);}finally{$('import').value='';}};
async function init(){
  try{
    await Promise.all(['assets/far.svg','assets/mid.svg','assets/near.svg'].map(src=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{assets.set(src,img);resolve();};img.onerror=()=>reject(new Error('Ressource indisponible : '+src));img.src=src;})));
    stage=new Konva.Stage({container:'canvas',width:1,height:1});layer=new Konva.Layer();stage.add(layer);ready=true;new ResizeObserver(refresh).observe($('canvas'));refresh();status('Prêt — Konva et Motion chargés.');
  }catch(e){status('Aperçu indisponible : '+e.message);refresh();}
}
refresh();init();
