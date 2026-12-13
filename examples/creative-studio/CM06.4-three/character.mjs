import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
export function createCharacter(color=0x81d8aa){
 const root=new THREE.Group(),mat=new THREE.MeshStandardMaterial({color,roughness:.65}),dark=new THREE.MeshStandardMaterial({color:0x172b38});
 const mesh=(g,m,x,y,z,parent=root)=>{const a=new THREE.Mesh(g,m);a.position.set(x,y,z);a.castShadow=true;parent.add(a);return a;};
 mesh(new THREE.CapsuleGeometry(.20,.28,5,12),mat,0,.03,0);
 mesh(new THREE.SphereGeometry(.23,16,12),mat,0,.39,0);
 for(const x of [-.08,.08])mesh(new THREE.SphereGeometry(.045,10,8),dark,x,.42,.21);
 const joints=[];
 for(const sign of [-1,1]){const arm=new THREE.Group(),leg=new THREE.Group();arm.position.set(sign*.24,.15,0);leg.position.set(sign*.12,-.2,0);root.add(arm,leg);mesh(new THREE.CapsuleGeometry(.065,.21,4,8),mat,0,-.12,0,arm);mesh(new THREE.CapsuleGeometry(.085,.20,4,8),mat,0,-.16,0,leg);joints.push({arm,leg,sign});}
 return {root,animate(time,moving){for(const {arm,leg,sign} of joints){const swing=moving?Math.sin(time*10)*.65*sign:Math.sin(time*2)*.035*sign;arm.rotation.x=swing;leg.rotation.x=-swing;}}};
}
// Local, self-contained files only. No external URL, network decoder, or remote resource.
export async function loadLocalCharacter(file){
 if(!file||file.size<20||file.size>12*1024*1024||!(/\.(glb|gltf)$/i.test(file.name)))throw Error('Invalid character file');
 const data=await file.arrayBuffer();let json,source=data;
 if(/\.glb$/i.test(file.name)){const v=new DataView(data);if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==data.byteLength||v.getUint32(16,true)!==0x4e4f534a||v.getUint32(12,true)>data.byteLength-20)throw Error('Invalid GLB');json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,v.getUint32(12,true))));}
 else{source=new TextDecoder().decode(data);json=JSON.parse(source);}
 if(json.asset?.version!=='2.0'||(json.nodes?.length??0)>512||(json.accessors?.length??0)>1024||(json.images?.length??0)>16||(json.animations?.length??0)>32||(json.extensionsUsed?.length??0)>0)throw Error('Unsupported asset complexity or extension');
 for(const a of json.accessors??[])if(!Number.isSafeInteger(a.count)||a.count<1||a.count>500000)throw Error('Accessor limit');
 for(const item of [...(json.buffers??[]),...(json.images??[])])if(item.uri!==undefined&&(typeof item.uri!=='string'||!/^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/=]+$/.test(item.uri)))throw Error('External or unsupported resource');
 const manager=new THREE.LoadingManager();manager.setURLModifier(url=>{if(!/^(blob:|data:)/.test(url))throw Error('External asset request blocked');return url;});
 const asset=await new GLTFLoader(manager).parseAsync(source,'');const root=clone(asset.scene),bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());if(!Number.isFinite(size.y)||size.y<.001||Math.max(size.x,size.y,size.z)>1e5)throw Error('Invalid character bounds');
 const wrapper=new THREE.Group();root.position.sub(center);wrapper.add(root);wrapper.scale.setScalar(1.15/Math.max(size.x,size.y,size.z));const mixer=new THREE.AnimationMixer(root);
 let current=null;const clips=asset.animations;
 return {root:wrapper,clips:clips.map(c=>c.name),bones:(()=>{let n=0;root.traverse(o=>{if(o.isBone)n++;});return n;})(),play(name){const c=clips.find(a=>a.name===name);if(!c)return false;const next=mixer.clipAction(c);if(current===next)return true;current?.fadeOut(.15);next.reset().fadeIn(.15).play();current=next;return true;},update(dt){mixer.update(Math.min(.1,Math.max(0,dt)));}};
}
