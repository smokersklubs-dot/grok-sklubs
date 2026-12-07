import * as THREE from 'three';
import {materialSettings} from './material-engine.mjs';
import {setSurface} from './shape-engine.mjs';
// Local, deterministic micro-relief. No external texture, no custom shader patch.
export function createMicroTexture(){
 const n=128,bytes=new Uint8Array(n*n*4);
 let seed=127;
 for(let i=0;i<n*n;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const shade=112+(seed>>>27);bytes.set([shade,shade,shade,255],i*4);}
 const t=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
 t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(3,2);
 t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
 return t;
}
export function applyStudioMaterial(mat,name,color,texture,compact){
 Object.assign(mat,materialSettings(name,compact));
 mat.color.set(color);mat.sheenColor.copy(mat.color);mat.emissive.copy(mat.color);
 const matte={silicone:.006,velvet:.015,rubber:.01,wax:.006,brushed:.003};
 const amount=matte[name]??0;
 mat.bumpMap=amount?texture:null;mat.bumpScale=amount;
 mat.needsUpdate=true;
}
export function addStudioLights(scene){
 scene.add(new THREE.HemisphereLight('#fff8ef','#555673',.72));
 const key=new THREE.DirectionalLight('#fff3df',2.45);key.position.set(-3.8,5.2,5);scene.add(key);
 const fill=new THREE.DirectionalLight('#d5e0ff',.6);fill.position.set(4,1.3,3);scene.add(fill);
 const rim=new THREE.DirectionalLight('#c2d0ff',1.45);rim.position.set(2,4,-4);scene.add(rim);
}
// Eye anchors use the actual deformed surface tangent plane rather than a radial guess.
export function createEyeAnchor(){
 const d=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3(),u=new THREE.Vector3(),v=new THREE.Vector3(),plus=new THREE.Vector3(),minus=new THREE.Vector3(),normal=new THREE.Vector3(),center=new THREE.Vector3(),front=new THREE.Vector3(0,0,1),up=new THREE.Vector3(0,1,0),right=new THREE.Vector3(1,0,0);
 return (mesh,pose,time,wave,shape,profile)=>{
  d.set(...pose.direction).normalize();
  u.crossVectors(Math.abs(d.y)>.9?right:up,d).normalize();v.crossVectors(d,u).normalize();
  setSurface(center,d,time,wave,shape,profile);
  setSurface(plus,a.copy(d).addScaledVector(u,.004).normalize(),time,wave,shape,profile);
  setSurface(minus,b.copy(d).addScaledVector(u,-.004).normalize(),time,wave,shape,profile);
  u.subVectors(plus,minus);
  setSurface(plus,a.copy(d).addScaledVector(v,.004).normalize(),time,wave,shape,profile);
  setSurface(minus,b.copy(d).addScaledVector(v,-.004).normalize(),time,wave,shape,profile);
  v.subVectors(plus,minus);normal.crossVectors(u,v).normalize();
  if(normal.lengthSq()<.5)normal.copy(d);if(normal.dot(d)<0)normal.negate();
  mesh.position.copy(center).addScaledVector(normal,.025*profile.eyeSize);
  mesh.quaternion.setFromUnitVectors(front,normal);mesh.scale.set(...pose.scale);
 };
}
