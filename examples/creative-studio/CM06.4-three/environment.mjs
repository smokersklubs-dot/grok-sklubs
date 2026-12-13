import * as THREE from 'three';
import {landscape,atmosphere} from './simulation.mjs';
export function createEnvironment(scene,level,seed=42){
 const data=landscape(seed),size=data.size,span=Math.max(level.width,level.height)*2.5;
 const center=new THREE.Vector3((level.width-1)/2,0,(level.height-1)/2);
 const terrain=new THREE.PlaneGeometry(span,span,size-1,size-1);terrain.rotateX(-Math.PI/2);
 const attr=terrain.attributes.position;for(let i=0;i<attr.count;i++)attr.setY(i,data.heights[i]-.16);attr.needsUpdate=true;terrain.computeVertexNormals();
 const land=new THREE.Mesh(terrain,new THREE.MeshStandardMaterial({color:0x52644b,roughness:.95}));land.position.copy(center);land.receiveShadow=true;scene.add(land);
 const plants=new THREE.InstancedMesh(new THREE.ConeGeometry(.22,.85,6),new THREE.MeshStandardMaterial({color:0x315e44}),data.plants.length),dummy=new THREE.Object3D();
 for(let i=0;i<data.plants.length;i++){const p=data.plants[i];dummy.position.set(center.x+(p.x/(size-1)-.5)*span,p.height-.16+.425*p.scale,center.z+(p.z/(size-1)-.5)*span);dummy.scale.setScalar(p.scale);dummy.updateMatrix();plants.setMatrixAt(i,dummy.matrix);}plants.instanceMatrix.needsUpdate=true;plants.computeBoundingSphere();scene.add(plants);
 const water=new THREE.Mesh(new THREE.PlaneGeometry(span*.28,span*.18),new THREE.MeshStandardMaterial({color:0x287a95,metalness:.15,roughness:.3,transparent:true,opacity:.76}));water.rotation.x=-Math.PI/2;water.position.set(center.x+span*.32,.24,center.z);scene.add(water);
 const count=400,positions=new Float32Array(count*3),rainGeo=new THREE.BufferGeometry(),rainAttr=new THREE.BufferAttribute(positions,3);rainAttr.setUsage(THREE.DynamicDrawUsage);rainGeo.setAttribute('position',rainAttr);
 for(let i=0;i<count;i++){positions[i*3]=center.x+(Math.sin(i*17.23)*.5)*span;positions[i*3+1]=(i*.137)%9;positions[i*3+2]=center.z+(Math.cos(i*13.71)*.5)*span;}
 const rain=new THREE.Points(rainGeo,new THREE.PointsMaterial({color:0x9acfff,size:.045,transparent:true,opacity:.65}));rain.frustumCulled=false;rain.visible=false;scene.add(rain);
 const skyDay=new THREE.Color(0x88b6d2),skyNight=new THREE.Color(0x101522),sky=new THREE.Color(),fog=new THREE.Color();
 return {update(tick,dt,sun,hemi){const a=atmosphere(tick,seed);sky.copy(skyNight).lerp(skyDay,a.sun*(1-a.cloud*.45));scene.background.copy(sky);scene.fog.color.copy(fog.copy(sky));scene.fog.near=a.rain?8:13;scene.fog.far=a.rain?24:span*2.5;sun.intensity=a.light*2.8;hemi.intensity=.35+a.light*1.5;const angle=(a.hour-6)/24*Math.PI*2;sun.position.set(center.x+Math.cos(angle)*12,Math.max(3,Math.sin(angle)*14),center.z+6);
 rain.visible=!!a.rain;if(rain.visible){for(let i=0;i<count;i++){positions[i*3+1]-=Math.min(.1,dt)*7;if(positions[i*3+1]<0)positions[i*3+1]+=9;}rainAttr.needsUpdate=true;}water.material.opacity=.7+.06*Math.sin(tick/90);return a;},stats(){return {terrainVertices:attr.count,plantInstances:data.plants.length,rainParticles:count};}};
}
export function cameraShot(camera,target,look,obstacles,dt){
 const direction=target.clone().sub(look),distance=direction.length();
 if(distance>.001){const ray=new THREE.Raycaster(look,direction.normalize(),.05,distance);const hit=ray.intersectObjects(obstacles,false)[0];if(hit)target.copy(look).addScaledVector(direction,Math.max(.35,hit.distance-.3));}
 camera.position.lerp(target,1-Math.exp(-8*Math.min(.1,dt)));camera.lookAt(look);
}
export function spatialTone(audio,position,listener,win=false){
 if(!audio||audio.state!=='running')return;
 const o=audio.createOscillator(),gain=audio.createGain(),p=audio.createPanner();p.panningModel='HRTF';p.distanceModel='inverse';p.refDistance=1;p.maxDistance=30;p.rolloffFactor=1;
 p.positionX.value=position.x;p.positionY.value=position.y;p.positionZ.value=position.z;
 audio.listener.positionX.value=listener.position.x;audio.listener.positionY.value=listener.position.y;audio.listener.positionZ.value=listener.position.z;
 const forward=listener.getWorldDirection(new THREE.Vector3()),up=new THREE.Vector3(0,1,0).applyQuaternion(listener.quaternion);
 for(const [name,value] of Object.entries({forwardX:forward.x,forwardY:forward.y,forwardZ:forward.z,upX:up.x,upY:up.y,upZ:up.z}))audio.listener[name].value=value;
 o.frequency.value=win?880:520;gain.gain.setValueAtTime(.055,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.17);o.connect(gain);gain.connect(p);p.connect(audio.destination);o.onended=()=>{o.disconnect();gain.disconnect();p.disconnect();};o.start();o.stop(audio.currentTime+.18);
}
