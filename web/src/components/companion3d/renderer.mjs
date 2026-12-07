import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {LivingEngine} from '../../../../tools/character-lab/src/engine.mjs';
import {setSurface,SHAPES} from '../../../../tools/character-lab/src/shape-engine.mjs';
import {DEFAULT_PROFILE} from '../../../../tools/character-lab/src/profiles.mjs';
import {materialSettings} from '../../../../tools/character-lab/src/material-engine.mjs';
import {eyePose,EYE_STYLES} from '../../../../tools/character-lab/src/eye-engine.mjs';
import {makeAccessory,disposeAccessory,ACCESSORIES} from '../../../../tools/character-lab/src/accessory-engine.mjs';

// The application uses the same procedural geometry and behavior as Character Lab.
// One optional canvas; no camera, microphone, network or independent agent.
export function createCompanionRenderer(host,{read,onFrame,onFailure}){
 let renderer,environment,pmrem,room,resizeObserver,intersectionObserver,raf=0,disposed=false,visible=true;
 const scene=new THREE.Scene();
 const engine=new LivingEngine();
 const resources=new Set();
 const own=x=>{resources.add(x);return x;};
 let accessory=null,accessoryKind='none';
 const listeners=[];
 const listen=(target,type,fn)=>{target.addEventListener(type,fn);listeners.push(()=>target.removeEventListener(type,fn));};
 function dispose(){
  if(disposed)return;disposed=true;cancelAnimationFrame(raf);
  resizeObserver?.disconnect();intersectionObserver?.disconnect();for(const off of listeners)off();
  if(accessory)disposeAccessory(accessory);
  for(const item of resources)item.dispose();
  room?.dispose();pmrem?.dispose();environment?.dispose();
  if(renderer){renderer.dispose();try{if(!renderer.getContext().isContextLost())renderer.forceContextLoss();}catch{}renderer.domElement.remove();}
 }
 function fail(){dispose();onFailure();}
 try{
  renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1;renderer.setClearColor(0,0);
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden','true');
  pmrem=new THREE.PMREMGenerator(renderer);room=new RoomEnvironment();
  environment=pmrem.fromScene(room,.05);scene.environment=environment.texture;scene.environmentIntensity=.65;
  room.dispose();room=null;pmrem.dispose();pmrem=null;
  const camera=new THREE.PerspectiveCamera(36,1,.1,50);camera.position.set(0,.1,6.6);camera.lookAt(0,.1,0);
  scene.add(new THREE.HemisphereLight('#f0edff','#55516b',.85));
  const key=new THREE.DirectionalLight('#fff4e8',2.3);key.position.set(-3,6,4);scene.add(key);
  const rim=new THREE.DirectionalLight('#abbcff',1.3);rim.position.set(3,3,-4);scene.add(rim);
  const root=new THREE.Group();scene.add(root);
  const geo=own(new THREE.SphereGeometry(1,40,28)),position=geo.attributes.position;
  const original=Float32Array.from(position.array);
  const bodyMat=own(new THREE.MeshPhysicalMaterial({roughness:.43,clearcoat:.22,clearcoatRoughness:.65}));
  root.add(new THREE.Mesh(geo,bodyMat));
  const eyeGeo=own(new THREE.SphereGeometry(1,20,16));
  const eyeMat=own(new THREE.MeshPhysicalMaterial({color:'#090a0d',roughness:.19,clearcoat:1}));
  const eyes=[-1,1].map(side=>{const mesh=new THREE.Mesh(eyeGeo,eyeMat);root.add(mesh);return {mesh,side};});
  const dir=new THREE.Vector3(),out=new THREE.Vector3(),front=new THREE.Vector3(0,0,1);
  let dirty=true,last=0,lastDraw=0,lastShape='',lastWave=-1,previousInput='',previousStatus='',lastMaterial='';
  const invalidate=()=>{dirty=true;};
  function resize(){const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();invalidate();}
  resizeObserver=new ResizeObserver(resize);resizeObserver.observe(host);resize();
  if('IntersectionObserver' in window){intersectionObserver=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;last=0;invalidate();});intersectionObserver.observe(host);}
  listen(document,'visibilitychange',()=>{last=0;invalidate();});
  listen(renderer.domElement,'webglcontextlost',event=>{event.preventDefault();fail();});
  listen(renderer.domElement,'pointermove',event=>{
   if(!read().look.follow)return;const rect=host.getBoundingClientRect();if(!rect.width||!rect.height)return;
   engine.setGaze((event.clientX-rect.left)/rect.width*2-1,-((event.clientY-rect.top)/rect.height*2-1));invalidate();
  });
  listen(renderer.domElement,'pointerleave',()=>{engine.clearGaze();invalidate();});
  listen(renderer.domElement,'pointerdown',()=>{const input=read();if(!input.reducedMotion&&!input.profile?.reducedMotion){engine.impulse(.5);invalidate();}});
  function draw(now){
   if(disposed)return;
   raf=requestAnimationFrame(draw);
   if(document.hidden||!visible){last=0;return;}
   if(now-lastDraw<1000/30-2)return;
   try{
    const input=read(),look=input.look,live=input.frame,custom=input.profile;
    const reduced=input.reducedMotion||!!custom?.reducedMotion;
    const p=custom??{...DEFAULT_PROFILE,shape:look.shape,color:look.color,eyeStyle:look.eyeStyle,accessory:look.accessory,energy:look.energy,eyeColor:look.color==='#17181b'?'#eeeeff':'#090a0d'};
    const shape=SHAPES.includes(p.shape)?p.shape:'pebble';
    const signature=JSON.stringify([live.state,live.rendererState,look,p,reduced]);
    if(signature!==previousInput){previousInput=signature;dirty=true;}
    const status=live.state+':'+live.signal;
    const statusChanged=status!==previousStatus;
    if(reduced&&!dirty&&!statusChanged){last=0;return;}
    dirty=false;lastDraw=now;
    const dt=last?Math.min(.05,(now-last)/1000):1/60;last=now;
    engine.setState(live.rendererState);engine.setAudio(live.level);engine.setPersonality(p.personality);
    if(!look.follow)engine.clearGaze();
    const still=!custom&&look.still&&live.state==='idle';
    const f=engine.step(dt,{reducedMotion:reduced,energy:still?0:p.energy,stiffness:p.stiffness,damping:p.damping,blinkEnabled:look.blink,ambientEnabled:look.follow&&!still});
    const wave=still?0:f.wave;
    const shapeKey=[shape,p.lobes,p.softness,p.width,p.height,p.depth].join('|');
    if(wave!==0||lastWave!==0||shapeKey!==lastShape){
     for(let i=0;i<position.count;i++){dir.fromArray(original,i*3);setSurface(out,dir,f.time,wave,shape,p);position.setXYZ(i,out.x,out.y,out.z);}
     position.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();lastShape=shapeKey;lastWave=wave;
    }
    const materialKey=p.material+':'+p.color;
    if(materialKey!==lastMaterial){
     bodyMat.color.set(p.color);Object.assign(bodyMat,materialSettings(p.material,true));bodyMat.sheenColor.copy(bodyMat.color);bodyMat.emissive.copy(bodyMat.color);bodyMat.needsUpdate=true;lastMaterial=materialKey;
    }
    eyeMat.color.set(p.eyeColor);
    const scale=still?[1,1,1]:f.scale;
    root.scale.set(...scale);root.rotation.z=still?0:-f.tilt;
    for(const {mesh,side} of eyes){const pose=eyePose(side,f,Object.hasOwn(EYE_STYLES,p.eyeStyle)?p:{...p,eyeStyle:'oval'});dir.set(...pose.direction);setSurface(out,dir,f.time,wave,shape,p);mesh.position.copy(out).addScaledVector(dir,.04*p.eyeSize);mesh.quaternion.setFromUnitVectors(front,dir);mesh.scale.set(...pose.scale);}
    const kind=ACCESSORIES.includes(p.accessory)?p.accessory:'none';
    if(kind!==accessoryKind){if(accessory)disposeAccessory(accessory);accessory=kind==='none'?null:makeAccessory(kind,true);if(accessory)root.add(accessory);accessoryKind=kind;}
    if(accessory){
     if(kind==='glasses'){dir.set(0,.09,1).normalize();setSurface(out,dir,f.time,wave,shape,p);accessory.position.copy(out);accessory.position.z+=.13;accessory.scale.set(p.width*p.eyeSpacing*1.35,p.eyeSize,1);}
     else {dir.set(0,1,0);setSurface(out,dir,f.time,wave,shape,p);accessory.position.copy(out);accessory.position.y+=kind==='halo'?.19:-.035;accessory.scale.setScalar(kind==='halo'?1.15:1);
      if(kind==='headphones'){accessory.position.y=out.y*.53;accessory.scale.set(p.width*1.85,out.y*1.15,p.depth);}
     }
    }
    renderer.render(scene,camera);host.dataset.companionState=live.state;host.dataset.voiceSignal=live.signal;host.dataset.profileShape=shape;host.dataset.profileMaterial=p.material;host.dataset.profileAccessory=kind;
    host.dataset.motionAudio=f.audio.toFixed(3);host.dataset.motionGazeX=f.gaze[0].toFixed(3);host.dataset.motionScaleY=root.scale.y.toFixed(3);
    if(statusChanged){previousStatus=status;onFrame(live);}
   }catch{fail();}
  }
  raf=requestAnimationFrame(draw);
  return {dispose};
 }catch(error){dispose();throw error;}
}
