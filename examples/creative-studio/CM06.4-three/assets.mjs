import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {createCharacter} from './character.mjs';
export const catalog=Object.freeze([{id:'scout',name:'Scout',color:0x81d8aa},{id:'sentinel',name:'Sentinel',color:0xe27973},{id:'guide',name:'Guide',color:0xe8c06a}].map(v=>Object.freeze({...v,rights:'original-procedural'})));
export function buildAsset(id){
 const def=catalog.find(c=>c.id===id);if(!def)throw Error('Unknown asset');
 const c=createCharacter(def.color),root=c.root;root.name='Character';
 const joints=root.children.filter(o=>o.isGroup);
 const tracks=joints.map((o,i)=>{o.name='Joint_'+i;const sign=i%2===0?1:-1;const values=[];for(const angle of [0,.5*sign,0,-.5*sign,0])values.push(...new THREE.Quaternion().setFromEuler(new THREE.Euler(angle,0,0)).toArray());return new THREE.QuaternionKeyframeTrack(o.name+'.quaternion',[0,.25,.5,.75,1],values);});
 const clip=new THREE.AnimationClip('Walk',1,tracks);
 return {root,clips:[clip],definition:def};
}
export async function exportAsset(id,binary=true){
 const a=buildAsset(id);
 try{return await new GLTFExporter().parseAsync(a.root,{binary,animations:a.clips,onlyVisible:true});}
 finally{const g=new Set(),m=new Set();a.root.traverse(o=>{if(o.geometry)g.add(o.geometry);if(o.material)m.add(o.material);});g.forEach(v=>v.dispose());m.forEach(v=>v.dispose());}
}
export function download(data,name,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
