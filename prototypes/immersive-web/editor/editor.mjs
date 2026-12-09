import Konva from 'konva';
import {animate} from 'motion';
import {frameAt} from '../scene.mjs';
import {initialScene,history,editLayer,reorder,parseScene,endpoint} from './model.mjs';
const $=id=>document.getElementById(id);
const h=history(initialScene()), reduce=matchMedia('(prefers-reduced-motion: reduce)');
let selected='near',progress=0,player=null,stage=null,layer=null,nodes=new Map(),assets=new Map(),dragging=false,ready=false;
const status=message=>{$('status').textContent=message;};
function stop(){if(player){player.stop();player=null;}}
function getLayer(){return h.scene.layers.find(l=>l.id===selected);}
function render(){
  if(!stage||!ready||dragging)return;
  const s=h.scene;
  for(const [index,f] of frameAt(s,progress).entries()){
    const n=nodes.get(f.id);if(!n)continue;
    n.setAttrs({x:f.x*s.canvas.width/100,y:f.y*s.canvas.height/100,width:s.canvas.width,height:s.canvas.height,opacity:f.opacity,draggable:f.id===selected&&progress===1});
    n.zIndex(index);
  }
  layer.batchDraw();
  $('progress').value=String(progress);$('time').value=Math.round(progress*100)+' %';
}
function setProgress(p){progress=Math.max(0,Math.min(1,p));render();}
function refresh(){
  const s=h.scene;
  if(!s.layers.some(l=>l.id===selected))selected=s.layers.at(-1).id;
  $('layers').replaceChildren(...s.layers.slice().reverse().map(l=>{
    const b=document.createElement('button');b.textContent=l.id;b.setAttribute('aria-pressed',String(l.id===selected));b.onclick=()=>{stop();selected=l.id;refresh();};return b;
  }));
  const l=getLayer();$('opacity').value=l.opacity;$('x').value=l.travel.x;$('y').value=l.travel.y;
  $('undo').disabled=!h.canUndo;$('redo').disabled=!h.canRedo;
  $('up').disabled=s.layers.at(-1).id===selected;$('down').disabled=s.layers[0].id===selected;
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
$('play').onclick=()=>safe(()=>{stop();if(reduce.matches){status('Lecture automatique désactivée : mouvement réduit. Utiliser le curseur.');return;}setProgress(0);player=animate(0,1,{duration:4,ease:'linear',onUpdate:setProgress});});
reduce.addEventListener('change',()=>{if(reduce.matches)stop();});
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(h.scene,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='horizon.scene.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onchange=async()=>{const f=$('import').files[0];if(!f)return;try{if(f.size>100000)throw new Error('Fichier trop volumineux');commit(parseScene(await f.text()));}catch(e){status(e.message);}finally{$('import').value='';}};
async function init(){
  try{
    await Promise.all(['assets/far.svg','assets/mid.svg','assets/near.svg'].map(src=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{assets.set(src,img);resolve();};img.onerror=()=>reject(new Error('Ressource indisponible : '+src));img.src=src;})));
    stage=new Konva.Stage({container:'canvas',width:1,height:1});layer=new Konva.Layer();stage.add(layer);ready=true;new ResizeObserver(refresh).observe($('canvas'));refresh();status('Prêt — Konva et Motion chargés.');
  }catch(e){status('Aperçu indisponible : '+e.message);refresh();}
}
refresh();init();
