import {validateTimeline,sampleTimeline} from './cinematic.mjs';
export async function makeBlenderPlan(glb,keys,title='Game cinematic'){
 if(!(glb instanceof ArrayBuffer)||glb.byteLength<28||glb.byteLength>8000000)throw Error('Invalid GLB');
 const h=new DataView(glb);if(h.getUint32(0,true)!==0x46546c67||h.getUint32(4,true)!==2||h.getUint32(8,true)!==glb.byteLength||h.getUint32(16,true)!==0x4e4f534a)throw Error('Invalid GLB header');
 keys=validateTimeline(keys);if(keys[0].time!==0||keys.at(-1).time>60||typeof title!=='string'||!title.trim()||title.length>100)throw Error('Invalid Blender timeline');
 const fps=30,end=Math.round(keys.at(-1).time*fps);if(end<1)throw Error('Timeline too short');
 // Existing CM05 Blender runner accepts at most 20 position/target samples per shot.
 const shots=[];for(let start=0;start<end;start+=120){const stop=Math.min(end,start+120),frames=[...new Set(Array.from({length:Math.min(20,stop-start+1)},(_,i)=>Math.round(start+i*(stop-start)/(Math.min(20,stop-start+1)-1))))];const first=sampleTimeline(keys,start/fps);shots.push({id:'shot-'+shots.length,label:'Shot '+(shots.length+1),start,end:stop,lens:Math.max(18,Math.min(120,18/Math.tan(first.fov*Math.PI/360))),camera:frames.map(frame=>{const k=sampleTimeline(keys,frame/fps);return {frame,position:k.position,target:k.target};})});}
 const hash=await crypto.subtle.digest('SHA-256',glb);return {version:1,revision:1,title,assetSha256:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join(''),identity:['Original procedural game asset'],fps,width:1280,height:720,renderer:'eevee',lights:[{id:'key',position:[4,6,3],target:[0,0,0],power:700,size:4,color:'#ffffff'}],shots,rigTracks:[],faceTracks:[]};
}
