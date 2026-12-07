import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {LivingEngine,STATES,rms} from './engine.mjs';
import {DEFAULT_PROFILE,MAX_PROFILE_BYTES,ProfileHistory,parseProfile,serializeProfile} from './profiles.mjs';
import './style.css';
const $=id=>document.getElementById(id);
const engine=new LivingEngine(), viewport=$('viewport'), error=$('error'), audio=$('audio');
const report=e=>{error.textContent=e instanceof Error?e.message:String(e);};
const mq=matchMedia('(prefers-reduced-motion: reduce)');$('reduced').checked=mq.matches;
const motionChanged=e=>{$('reduced').checked=e.matches;};mq.addEventListener('change',motionChanged);
const labels=['Repos','Écoute','Réflexion','Parole','Recherche','Code','Travail','Attente','Succès','Erreur','Sommeil','Interruption'];
for(let i=0;i<STATES.length;i++)$('state').add(new Option(labels[i],STATES[i]));
function state(s){engine.setState(s);$('state').value=s;dirty=true;}
$('state').onchange=()=>state($('state').value);
$('personality').onchange=()=>engine.setPersonality($('personality').value);
$('touch').onclick=()=>engine.impulse();
let renderer,scene,camera,controls,body,group,eyes,geometry,mat,observer,frameId=0,environment,visibilityObserver,shadowTexture;
let dirty=true,visible=true;
const compact=matchMedia('(max-width: 800px)').matches;
const invalidate=()=>{dirty=true;};
// One lightweight RAF scheduler; no WebGL drawing while hidden, off-screen or static.
document.addEventListener('visibilitychange',invalidate);
for(const type of ['input','change','click'])document.addEventListener(type,invalidate);
let stopped=false,lost=false,ctx=null,analyser=null,source=null,stream=null,mediaSource=null,mode=null,url=null,audioEpoch=0;
function disconnectAudio(){if(source){source.disconnect();source=null;}if(analyser){analyser.disconnect();analyser=null;}if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}mode=null;}
function stopAudio(){audioEpoch++;audio.pause();disconnectAudio();engine.setAudio(0);state('idle');$('meter').textContent='Audio : 0 %';}
async function context(){if(!ctx)ctx=new AudioContext();await ctx.resume();return ctx;}
function connect(input,listen){analyser=ctx.createAnalyser();analyser.fftSize=1024;input.connect(analyser);source=input;if(listen)analyser.connect(ctx.destination);}
$('file').onchange=()=>{stopAudio();if(url)URL.revokeObjectURL(url);const file=$('file').files?.[0];url=file?URL.createObjectURL(file):null;if(url)audio.src=url;else audio.removeAttribute('src');audio.load();};
audio.addEventListener('play',async()=>{const token=++audioEpoch;try{disconnectAudio();await context();if(token!==audioEpoch||audio.paused)return;mediaSource??=ctx.createMediaElementSource(audio);connect(mediaSource,true);mode='file';state('speaking');}catch(e){stopAudio();report(e);}});
audio.addEventListener('pause',()=>{if(mode==='file'&&audio.paused){audioEpoch++;disconnectAudio();engine.setAudio(0);state('idle');}});
audio.addEventListener('ended',()=>{if(mode==='file')stopAudio();});
$('mic').onclick=async()=>{stopAudio();const token=++audioEpoch;try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Micro indisponible : utiliser localhost ou HTTPS.');const input=await navigator.mediaDevices.getUserMedia({audio:true});if(token!==audioEpoch||stopped){input.getTracks().forEach(t=>t.stop());return;}stream=input;await context();if(token!==audioEpoch||!stream)return;connect(ctx.createMediaStreamSource(stream),false);mode='mic';state('speaking');}catch(e){if(token===audioEpoch){stopAudio();report(e);}}};
$('stop').onclick=stopAudio;
const STORAGE_KEY='sklubot.character-lab.profile.v1';
const readProfile=()=>({schemaVersion:1,shape:$('shape').value,material:$('material').value,color:$('color').value,personality:$('personality').value,energy:+$('energy').value/100,stiffness:+$('stiffness').value,damping:+$('damping').value,reducedMotion:$('reduced').checked});
const history=new ProfileHistory(readProfile());
function profileStatus(message){$('profile-status').textContent=message;}
function refreshHistory(){$('undo').disabled=!history.canUndo;$('redo').disabled=!history.canRedo;}
function applyProfile(p){
 for(const key of ['shape','material','color','personality','stiffness','damping'])$(key).value=String(p[key]);
 $('energy').value=String(p.energy*100);$('reduced').checked=p.reducedMotion;
 engine.setPersonality(p.personality);if(mat)material();dirty=true;refreshHistory();
}
function commitProfile(p){history.commit(p);applyProfile(history.value);}
for(const id of ['shape','material','color','personality','energy','stiffness','damping','reduced']){
 $(id).addEventListener('change',()=>{history.commit(readProfile());refreshHistory();});
}
mq.addEventListener('change',()=>{history.commit(readProfile());refreshHistory();invalidate();});
$('undo').onclick=()=>applyProfile(history.undo());$('redo').onclick=()=>applyProfile(history.redo());
$('reset-profile').onclick=()=>commitProfile({...DEFAULT_PROFILE,reducedMotion:mq.matches});
$('import-profile').onchange=async()=>{const file=$('import-profile').files?.[0];if(!file)return;try{if(file.size>MAX_PROFILE_BYTES)throw Error('Profil trop volumineux');commitProfile(parseProfile(await file.text()));profileStatus('Profil importé.');}catch(e){profileStatus('Import refusé : '+e.message);}finally{$('import-profile').value='';}};
$('save-local').onclick=()=>{try{localStorage.setItem(STORAGE_KEY,serializeProfile(readProfile()));profileStatus('Profil sauvegardé sur cet appareil.');}catch(e){profileStatus('Sauvegarde impossible : '+e.message);}};
$('load-local').onclick=()=>{try{const data=localStorage.getItem(STORAGE_KEY);if(data===null)throw Error('Aucun profil local');commitProfile(parseProfile(data));profileStatus('Profil restauré.');}catch(e){profileStatus('Restauration impossible : '+e.message);}};
$('save').onclick=()=>{try{const href=URL.createObjectURL(new Blob([serializeProfile(readProfile())],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download='sklubot-character-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);}catch(e){profileStatus('Export impossible : '+e.message);}};
refreshHistory();
const sample=new Float32Array(1024);
const base=new THREE.Vector3(),p=new THREE.Vector3(),eyeDirection=new THREE.Vector3(),front=new THREE.Vector3(0,0,1);
function surface(dir,t,wave,shape){
 const {x,y,z}=dir, angle=Math.atan2(y,x);
 const ring=Math.max(0,1-z*z);
 let radius=1;
 if(shape==='cloud')radius+=.085*Math.cos(6*angle)*ring*ring+.028*Math.sin(3*y+4*x);
 if(shape==='star')radius+=.16*Math.cos(5*angle-Math.PI/2)*ring*ring;
 if(shape==='drop')radius+=.14*y+.06*y*y;
 if(shape==='pebble')radius+=.035*Math.cos(3*angle)*ring;
 radius+=wave*(Math.sin(4*x+2*y+t*2)+.55*Math.cos(5*y-3*z-t*1.3));
 return p.set(x*radius,y*radius*(shape==='drop'?1.13:1),z*radius*.82);
}
const styles={silicone:{roughness:.43,metalness:0,clearcoat:.22,clearcoatRoughness:.65,sheen:0,transmission:0},velvet:{roughness:.95,metalness:0,clearcoat:0,sheen:1,sheenRoughness:.9,transmission:0},jelly:{roughness:.17,metalness:0,clearcoat:1,clearcoatRoughness:.15,sheen:0,transmission:.22,thickness:.8,ior:1.4},chrome:{roughness:.18,metalness:.95,clearcoat:.5,sheen:0,transmission:0},energy:{roughness:.28,metalness:.18,clearcoat:.6,sheen:0,transmission:0}};
function material(){mat.color.set($('color').value);Object.assign(mat,styles[$('material').value]);if(compact)mat.transmission=0;mat.sheenColor.copy(mat.color);mat.emissive.set($('color').value);mat.emissiveIntensity=$('material').value==='energy'?.35:0;mat.needsUpdate=true;invalidate();}
function resize(){const w=viewport.clientWidth,h=viewport.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();invalidate();}
function start(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,compact?1:1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
 // A diffuse contact shadow replaces the costly shadow pass in this single-character preview.
 renderer.shadowMap.enabled=false;
 viewport.append(renderer.domElement);
 scene=new THREE.Scene();scene.background=new THREE.Color('#252735');camera=new THREE.PerspectiveCamera(36,1,.1,80);camera.position.set(0,1.25,5.5);
 controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,1.0,0);controls.enableDamping=true;controls.enablePan=false;controls.minDistance=3;controls.maxDistance=9;controls.maxPolarAngle=Math.PI*.62;controls.update();controls.saveState();controls.addEventListener('change',invalidate);$('reset').onclick=()=>{controls.reset();invalidate();};
 const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();environment=pmrem.fromScene(room,.05);scene.environment=environment.texture;scene.environmentIntensity=.65;room.dispose();pmrem.dispose();
 scene.add(new THREE.HemisphereLight('#f0edff','#55516b',.85));
 const key=new THREE.DirectionalLight('#fff4e8',2.3);key.position.set(-3,6,4);scene.add(key);
 const rim=new THREE.DirectionalLight('#abbcff',1.3);rim.position.set(3,3,-4);scene.add(rim);
 // Seamless dark studio floor and generated soft contact shadow, no external textures.
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshBasicMaterial({color:'#252735',toneMapped:false}));floor.rotation.x=-Math.PI/2;scene.add(floor);
 const n=64,rgba=new Uint8Array(n*n*4);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4,d=Math.hypot((x+.5-n/2)/(n/2),(y+.5-n/2)/(n/2));rgba[i+3]=Math.round(135*Math.pow(Math.max(0,1-d*d),2.6));}
 shadowTexture=new THREE.DataTexture(rgba,n,n,THREE.RGBAFormat);shadowTexture.magFilter=THREE.LinearFilter;shadowTexture.minFilter=THREE.LinearFilter;shadowTexture.needsUpdate=true;
 const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.1,2.1),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false,toneMapped:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.012;scene.add(shadow);
 group=new THREE.Group();group.position.y=1.15;scene.add(group);
 geometry=new THREE.SphereGeometry(1,compact?40:64,compact?28:40);const positions=geometry.attributes.position;const original=Float32Array.from(positions.array);
 mat=new THREE.MeshPhysicalMaterial();body=new THREE.Mesh(geometry,mat);body.castShadow=true;body.receiveShadow=true;group.add(body);material();
 $('color').oninput=material;$('material').onchange=material;
 const eyeMat=new THREE.MeshPhysicalMaterial({color:'#090a0d',roughness:.19,metalness:0,clearcoat:1});
 const eyeGeo=new THREE.SphereGeometry(1,compact?20:32,compact?16:24);eyes=[-1,1].map(side=>{const eye=new THREE.Mesh(eyeGeo,eyeMat);group.add(eye);return {eye,side};});
 let down=null;
 renderer.domElement.addEventListener('pointermove',e=>{const b=renderer.domElement.getBoundingClientRect();engine.setGaze((e.clientX-b.left)/b.width*2-1,-((e.clientY-b.top)/b.height*2-1));});
 renderer.domElement.addEventListener('pointerleave',()=>{engine.setGaze(0,0);down=null;});
 renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
 renderer.domElement.addEventListener('pointerup',e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<8)engine.impulse();down=null;});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;cancelAnimationFrame(frameId);report('Contexte WebGL perdu. Actualiser le laboratoire pour relancer.');});
 observer=new ResizeObserver(resize);observer.observe(viewport);resize();
 if('IntersectionObserver' in window){visibilityObserver=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;invalidate();});visibilityObserver.observe(viewport);}
 let last=0,count=0,windowStart=0,lastDraw=0,lastMeter=0,previousShape='',previousWave=-1;
 function frame(now){if(stopped||lost)return;frameId=requestAnimationFrame(frame);
  if(document.hidden||!visible){last=0;windowStart=0;count=0;return;}
  const reduced=$('reduced').checked;controls.update();
  if(now-lastMeter>=250){let level=0;if(analyser){analyser.getFloatTimeDomainData(sample);level=Math.min(1,rms(sample)*3);}engine.setAudio(level);$('meter').textContent='Audio : '+Math.round(level*100)+' %';lastMeter=now;}
  if(reduced&&!dirty){last=0;windowStart=0;count=0;return;}
  if(!dirty&&compact&&now-lastDraw<1000/30-2)return;
  dirty=false;lastDraw=now;
  const dt=last?Math.min(.05,(now-last)/1000):1/60;last=now;
  if(!reduced&&analyser){analyser.getFloatTimeDomainData(sample);engine.setAudio(Math.min(1,rms(sample)*3));}
  const f=engine.step(dt,{reducedMotion:reduced,energy:+$('energy').value/100,stiffness:+$('stiffness').value,damping:+$('damping').value});
  const shape=$('shape').value;
  if(f.wave!==0||previousWave!==0||shape!==previousShape){for(let i=0;i<positions.count;i++){base.fromArray(original,i*3);surface(base,f.time,f.wave,shape);positions.setXYZ(i,p.x,p.y,p.z);}positions.needsUpdate=true;geometry.computeVertexNormals();previousShape=shape;previousWave=f.wave;}
  group.scale.set(...f.scale);group.rotation.z=-f.tilt;group.position.y=1.17*f.scale[1];
  for(const {eye,side} of eyes){eyeDirection.set(side*.31+f.gaze[0]*.105,.09+f.gaze[1]*.09,1).normalize();surface(eyeDirection,f.time,f.wave,shape);eye.position.copy(p).addScaledVector(eyeDirection,.045);eye.quaternion.setFromUnitVectors(front,eyeDirection);eye.scale.set(.115,.19*f.eyeOpen,.075);}
  renderer.render(scene,camera);
  if(reduced){$('fps').textContent='Rendu à la demande';}else{count++;if(!windowStart)windowStart=now;if(now-windowStart>=750){$('fps').textContent=Math.max(1,Math.round(count*1000/(now-windowStart)))+' FPS';windowStart=now;count=0;}}
 }
 frameId=requestAnimationFrame(frame);
}
try{start();}catch(e){report('Rendu 3D indisponible : '+(e instanceof Error?e.message:String(e)));}
window.addEventListener('pagehide',e=>{stopAudio();if(e.persisted)return;stopped=true;cancelAnimationFrame(frameId);mq.removeEventListener('change',motionChanged);observer?.disconnect();visibilityObserver?.disconnect();document.removeEventListener('visibilitychange',invalidate);for(const type of ['input','change','click'])document.removeEventListener(type,invalidate);controls?.dispose();const materials=new Set(),geometries=new Set();scene?.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);materials.add(o.material);}});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();environment?.dispose();shadowTexture?.dispose();renderer?.dispose();if(url)URL.revokeObjectURL(url);if(ctx&&ctx.state!=='closed')void ctx.close();},{once:false});
