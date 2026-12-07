import * as THREE from 'three';
import {materialSettings} from './material-engine.mjs';
import {setSurface} from './shape-engine.mjs';
// Two broad reflection cards keep the eyes readable at avatar scale. The scene
// exists only while baking the environment; no external HDR or runtime lights.
// The caller owns the returned render target and must dispose it on teardown.
export function createStudioEnvironment(renderer){
 const studio=new THREE.Scene();studio.background=new THREE.Color('#292c36');
 const geometry=new THREE.PlaneGeometry(1,1),materials=[];
 const card=(color,intensity,width,height,x,y,z)=>{
  const material=new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(intensity),side:THREE.DoubleSide,toneMapped:false});materials.push(material);
  const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.scale.set(width,height,1);mesh.lookAt(0,0,0);studio.add(mesh);
 };
 card('#fff4e7',5.5,4.2,3.3,-4.2,4.5,6);
 card('#d7e3ff',2.2,1.8,4,5,1.5,-2.5);
 const pmrem=new THREE.PMREMGenerator(renderer);
 try{return pmrem.fromScene(studio,.035,.1,30,{size:128});}
 finally{pmrem.dispose();geometry.dispose();for(const material of materials)material.dispose();studio.clear();}
}
export function createStudioEyeMaterial(){
 return new THREE.MeshPhysicalMaterial({color:'#080a10',roughness:.16,metalness:0,ior:1.46,specularIntensity:.8,clearcoat:.65,clearcoatRoughness:.10,envMapIntensity:1});
}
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
 const matte={silicone:.003,velvet:.012,rubber:.008,wax:.004,brushed:.002};
 const amount=matte[name]??0;
 mat.bumpMap=amount?texture:null;mat.bumpScale=amount;
 mat.needsUpdate=true;
}
export function addStudioLights(scene){
 scene.add(new THREE.HemisphereLight('#fff8ef','#45445d',.38));
 const key=new THREE.DirectionalLight('#fff2df',1.8);key.position.set(-4.2,5.1,4.2);scene.add(key);
 const fill=new THREE.DirectionalLight('#dbe4ff',.42);fill.position.set(4,1.3,3);scene.add(fill);
 const rim=new THREE.DirectionalLight('#c6d5ff',.85);rim.position.set(2,4,-4);scene.add(rim);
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
  // NOVA's lens rim sits inside the skin, avoiding the glued-on bead effect in profile.
  mesh.position.copy(center).addScaledVector(normal,(shape==='nova'?-.012:.025)*profile.eyeSize);
  mesh.quaternion.setFromUnitVectors(front,normal);mesh.scale.set(...pose.scale);
 };
}
