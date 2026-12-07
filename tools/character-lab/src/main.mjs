import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {LivingEngine,STATES,rms} from './engine.mjs';
import {DEFAULT_PROFILE,MAX_PROFILE_BYTES,ProfileHistory,parseProfile,serializeProfile} from './profiles.mjs';
import {SHAPES,SHAPE_LABELS,setSurface} from './shape-engine.mjs';
import {MATERIALS} from './material-engine.mjs';
import {COLLECTION,collectionProfile} from './collection.mjs';
import {portraitFraming} from './art-direction.mjs';
import {createMicroTexture,applyStudioMaterial,addStudioLights,createEyeAnchor,createStudioEnvironment,createStudioEyeMaterial} from './studio-look.mjs';
import {EYE_LABELS,eyePose} from './eye-engine.mjs';
import {ACCESSORIES,ACCESSORY_LABELS,makeAccessory,disposeAccessory} from './accessory-engine.mjs';
import './style.css';
const $=id=>document.getElementById(id);
const engine=new LivingEngine(), viewport=$('viewport'), error=$('error'), audio=$('audio');
const report=e=>{error.textContent=e instanceof Error?e.message:String(e);};
function fillOptions(id,keys,label){const node=$(id);node.replaceChildren(...keys.map(k=>new Option(label(k),k)));node.value=DEFAULT_PROFILE[id];}
fillOptions('shape',SHAPES,k=>SHAPE_LABELS[k]);fillOptions('material',Object.keys(MATERIALS),k=>MATERIALS[k].label);
fillOptions('eyeStyle',Object.keys(EYE_LABELS),k=>EYE_LABELS[k]);fillOptions('accessory',ACCESSORIES,k=>ACCESSORY_LABELS[k]);
const mq=matchMedia('(prefers-reduced-motion: reduce)');let preferredReduced=DEFAULT_PROFILE.reducedMotion;
const syncMotionPreference=()=>{$('reduced').checked=preferredReduced||mq.matches;$('reduced').disabled=mq.matches;};syncMotionPreference();
const motionChanged=()=>{syncMotionPreference();invalidate();};mq.addEventListener('change',motionChanged);
const labels=['Repos','Écoute','Réflexion','Parole','Recherche','Code','Travail','Attente','Succès','Erreur','Sommeil','Interruption'];
for(let i=0;i<STATES.length;i++)$('state').add(new Option(labels[i],STATES[i]));
function state(s){engine.setState(s);$('state').value=s;dirty=true;}
$('state').onchange=()=>state($('state').value);
$('personality').onchange=()=>engine.setPersonality($('personality').value);
$('touch').onclick=()=>engine.impulse();
let renderer,scene,camera,controls,body,group,eyes,geometry,mat,observer,frameId=0,environment,visibilityObserver,shadowTexture,microTexture,eyeMat,accessoryGroup,accessoryKind='none';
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
const textFields=['shape','material','color','personality','eyeStyle','eyeColor','accessory'];
const numberFields=['stiffness','damping','lobes','softness','width','height','depth','eyeSize','eyeSpacing'];
const readProfile=()=>({schemaVersion:2,...Object.fromEntries(textFields.map(k=>[k,$(k).value])),...Object.fromEntries(numberFields.map(k=>[k,+$(k).value])),energy:+$('energy').value/100,reducedMotion:preferredReduced});
const history=new ProfileHistory(readProfile());
for(const entry of COLLECTION)$('collection').add(new Option(entry.name,entry.id));
$('apply-collection').disabled=true;
$('collection').onchange=()=>{$('apply-collection').disabled=!$('collection').value;};
$('apply-collection').onclick=()=>{const id=$('collection').value;if(!id)return;commitProfile({...collectionProfile(id),reducedMotion:preferredReduced});profileStatus('Personnage appliqué : '+COLLECTION.find(x=>x.id===id).name);};
function profileStatus(message){$('profile-status').textContent=message;}
function refreshHistory(){$('undo').disabled=!history.canUndo;$('redo').disabled=!history.canRedo;}
function applyProfile(p){
 for(const key of [...textFields,...numberFields])$(key).value=String(p[key]);
 $('energy').value=String(p.energy*100);preferredReduced=p.reducedMotion;syncMotionPreference();
 engine.setPersonality(p.personality);if(mat)material();dirty=true;refreshHistory();
}
function commitProfile(p){history.commit(p);applyProfile(history.value);}
$('reduced').addEventListener('change',()=>{if(!mq.matches)preferredReduced=$('reduced').checked;});
for(const id of [...textFields,...numberFields,'energy','reduced']){
 $(id).addEventListener('change',()=>{history.commit(readProfile());refreshHistory();});
}
$('undo').onclick=()=>applyProfile(history.undo());$('redo').onclick=()=>applyProfile(history.redo());
$('reset-profile').onclick=()=>commitProfile(DEFAULT_PROFILE);
$('import-profile').onchange=async()=>{const file=$('import-profile').files?.[0];if(!file)return;try{if(file.size>MAX_PROFILE_BYTES)throw Error('Profil trop volumineux');commitProfile(parseProfile(await file.text()));profileStatus('Profil importé.');}catch(e){profileStatus('Import refusé : '+e.message);}finally{$('import-profile').value='';}};
$('save-local').onclick=()=>{try{localStorage.setItem(STORAGE_KEY,serializeProfile(readProfile()));profileStatus('Profil sauvegardé sur cet appareil.');}catch(e){profileStatus('Sauvegarde impossible : '+e.message);}};
$('load-local').onclick=()=>{try{const data=localStorage.getItem(STORAGE_KEY);if(data===null)throw Error('Aucun profil local');commitProfile(parseProfile(data));profileStatus('Profil restauré.');}catch(e){profileStatus('Restauration impossible : '+e.message);}};
$('save').onclick=()=>{try{const href=URL.createObjectURL(new Blob([serializeProfile(readProfile())],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download='sklubot-character-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);}catch(e){profileStatus('Export impossible : '+e.message);}};
refreshHistory();
const sample=new Float32Array(1024);
const base=new THREE.Vector3(),p=new THREE.Vector3(),eyeDirection=new THREE.Vector3(),anchorEye=createEyeAnchor();
function surface(dir,t,wave,shape,profile){return setSurface(p,dir,t,wave,shape,profile);}
function material(){
 applyStudioMaterial(mat,$('material').value,$('color').value,microTexture,compact);invalidate();
}
function updateAccessory(profile,f){
 const kind=profile.accessory;
 if(kind!==accessoryKind){
  if(accessoryGroup)disposeAccessory(accessoryGroup);
  accessoryGroup=kind==='none'?null:makeAccessory(kind,compact);
  if(accessoryGroup)group.add(accessoryGroup);accessoryKind=kind;
 }
 if(!accessoryGroup)return;
 if(kind==='halo'||kind==='sprout'){
  eyeDirection.set(0,1,0);surface(eyeDirection,f.time,f.wave,profile.shape,profile);
  accessoryGroup.position.copy(p);accessoryGroup.position.y+=kind==='halo'?.19:-.035;
  accessoryGroup.scale.setScalar(kind==='halo'?1.15:1);
 }else if(kind==='glasses'){
  eyeDirection.set(0,.09,1).normalize();surface(eyeDirection,f.time,f.wave,profile.shape,profile);
  accessoryGroup.position.copy(p);accessoryGroup.position.z+=.13;
  accessoryGroup.scale.set(profile.width*profile.eyeSpacing*1.35,profile.eyeSize,1);
 }else if(kind==='headphones'){
  eyeDirection.set(0,1,0);surface(eyeDirection,f.time,f.wave,profile.shape,profile);
  accessoryGroup.position.set(0,p.y*.53,0);accessoryGroup.scale.set(profile.width*1.85,p.y*1.15,profile.depth);
 }
}
function resize(){const w=viewport.clientWidth,h=viewport.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();invalidate();}
function reviewView(){
 if(!controls)return;
 controls.autoRotate=false;$('turntable').setAttribute('aria-pressed','false');
 const name=$('view-angle').value;
 if(name==='initial'){controls.reset();invalidate();return;}
 const profile=readProfile(),framing=portraitFraming(camera.aspect,profile);
 const target=1.17*profile.height+framing.targetY,angle={front:0,quarter:Math.PI/4,profile:Math.PI/2,back:Math.PI}[name]??0;
 controls.target.set(0,target,0);camera.position.set(Math.sin(angle)*framing.distance,target+framing.distance*.035,Math.cos(angle)*framing.distance);
 controls.update();invalidate();
}
function start(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,compact?1:1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.94;
 // A diffuse contact shadow replaces the costly shadow pass in this single-character preview.
 renderer.shadowMap.enabled=false;
 viewport.append(renderer.domElement);
 scene=new THREE.Scene();scene.background=new THREE.Color('#252735');camera=new THREE.PerspectiveCamera(36,1,.1,80);camera.position.set(0,1.25,5.5);
 controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,1.0,0);controls.enableDamping=true;controls.enablePan=false;controls.minDistance=3;controls.maxDistance=9;controls.maxPolarAngle=Math.PI*.62;controls.autoRotateSpeed=.9;controls.update();controls.saveState();controls.addEventListener('change',invalidate);$('reset').onclick=()=>{$('view-angle').value='initial';reviewView();};
 $('view-angle').onchange=reviewView;
 $('turntable').onclick=()=>{if($('reduced').checked||mq.matches)return;controls.autoRotate=!controls.autoRotate;$('turntable').setAttribute('aria-pressed',String(controls.autoRotate));invalidate();};
 controls.addEventListener('start',()=>{controls.autoRotate=false;$('turntable').setAttribute('aria-pressed','false');$('view-angle').value='initial';});
 environment=createStudioEnvironment(renderer);scene.environment=environment.texture;scene.environmentIntensity=1;
 addStudioLights(scene);microTexture=createMicroTexture();
 // Seamless dark studio floor and generated soft contact shadow, no external textures.
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshBasicMaterial({color:'#252735',toneMapped:false}));floor.rotation.x=-Math.PI/2;scene.add(floor);
 $('stage-theme').onchange=()=>{const color=$('stage-theme').value==='light'?'#eeeae3':'#252735';scene.background.set(color);floor.material.color.set(color);invalidate();};
 const n=64,rgba=new Uint8Array(n*n*4);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4,d=Math.hypot((x+.5-n/2)/(n/2),(y+.5-n/2)/(n/2));rgba[i+3]=Math.round(135*Math.pow(Math.max(0,1-d*d),2.6));}
 shadowTexture=new THREE.DataTexture(rgba,n,n,THREE.RGBAFormat);shadowTexture.magFilter=THREE.LinearFilter;shadowTexture.minFilter=THREE.LinearFilter;shadowTexture.needsUpdate=true;
 const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.1,2.1),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false,toneMapped:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.012;scene.add(shadow);
 group=new THREE.Group();group.position.y=1.15;scene.add(group);
 geometry=new THREE.SphereGeometry(1,compact?40:64,compact?28:40);const positions=geometry.attributes.position;const original=Float32Array.from(positions.array);
 mat=new THREE.MeshPhysicalMaterial();body=new THREE.Mesh(geometry,mat);body.castShadow=true;body.receiveShadow=true;group.add(body);material();
 $('color').oninput=material;$('material').onchange=material;
 eyeMat=createStudioEyeMaterial();
 const eyeGeo=new THREE.SphereGeometry(1,compact?20:32,compact?16:24);eyes=[-1,1].map(side=>{const eye=new THREE.Mesh(eyeGeo,eyeMat);group.add(eye);return {eye,side};});
 let down=null;
 renderer.domElement.addEventListener('pointermove',e=>{const b=renderer.domElement.getBoundingClientRect();engine.setGaze((e.clientX-b.left)/b.width*2-1,-((e.clientY-b.top)/b.height*2-1));});
 renderer.domElement.addEventListener('pointerleave',()=>{engine.clearGaze();down=null;});
 renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
 renderer.domElement.addEventListener('pointerup',e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<8)engine.impulse();down=null;});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;cancelAnimationFrame(frameId);report('Contexte WebGL perdu. Actualiser le laboratoire pour relancer.');});
 observer=new ResizeObserver(resize);observer.observe(viewport);resize();
 if('IntersectionObserver' in window){visibilityObserver=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;invalidate();});visibilityObserver.observe(viewport);}
 let last=0,count=0,windowStart=0,lastDraw=0,lastMeter=0,previousShape='',previousWave=-1,previousReview='';
 function frame(now){if(stopped||lost)return;frameId=requestAnimationFrame(frame);
  if(document.hidden||!visible){last=0;windowStart=0;count=0;return;}
  const reduced=$('reduced').checked||mq.matches;
  $('turntable').disabled=reduced;
  if(reduced&&controls.autoRotate){controls.autoRotate=false;$('turntable').setAttribute('aria-pressed','false');}
  controls.update(last?Math.min(.05,(now-last)/1000):1/60);
  if(now-lastMeter>=250){let level=0;if(analyser){analyser.getFloatTimeDomainData(sample);level=Math.min(1,rms(sample)*3);}engine.setAudio(level);$('meter').textContent='Audio : '+Math.round(level*100)+' %';lastMeter=now;}
  if(reduced&&!dirty){last=0;windowStart=0;count=0;return;}
  if(!dirty&&compact&&now-lastDraw<1000/30-2)return;
  dirty=false;lastDraw=now;
  const dt=last?Math.min(.05,(now-last)/1000):1/60;last=now;
  if(!reduced&&analyser){analyser.getFloatTimeDomainData(sample);engine.setAudio(Math.min(1,rms(sample)*3));}
  const f=engine.step(dt,{reducedMotion:reduced,energy:+$('energy').value/100,stiffness:+$('stiffness').value,damping:+$('damping').value});
  const profile=readProfile(),shape=profile.shape;
  const reviewKey=[camera.aspect,profile.width,profile.height,profile.depth,profile.accessory,shape,$('view-angle').value].join('|');
  if(reviewKey!==previousReview){if($('view-angle').value!=='initial')reviewView();previousReview=reviewKey;}
  const shapeKey=[shape,profile.lobes,profile.softness,profile.width,profile.height,profile.depth].join('|');
  if(f.wave!==0||previousWave!==0||shapeKey!==previousShape){for(let i=0;i<positions.count;i++){base.fromArray(original,i*3);surface(base,f.time,f.wave,shape,profile);positions.setXYZ(i,p.x,p.y,p.z);}positions.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();previousShape=shapeKey;previousWave=f.wave;}
  group.scale.set(...f.scale);group.rotation.z=-f.tilt;group.position.y=1.17*f.scale[1]*profile.height;
  eyeMat.color.set(profile.eyeColor);
  for(const {eye,side} of eyes)anchorEye(eye,eyePose(side,f,profile),f.time,f.wave,shape,profile);
  updateAccessory(profile,f);
  renderer.render(scene,camera);
  viewport.dataset.renderedShape=shape;viewport.dataset.renderedMaterial=profile.material;viewport.dataset.renderedAccessory=accessoryKind;viewport.dataset.renderedEyes=profile.eyeStyle;
  viewport.dataset.reviewAngle=$('view-angle').value;viewport.dataset.reviewTheme=$('stage-theme').value;
  viewport.dataset.reviewDistance=camera.position.distanceTo(controls.target).toFixed(3);
  if(reduced){$('fps').textContent='Rendu à la demande';}else{count++;if(!windowStart)windowStart=now;if(now-windowStart>=750){$('fps').textContent=(count*1000/(now-windowStart)).toFixed(1)+' FPS';windowStart=now;count=0;}}
 }
 frameId=requestAnimationFrame(frame);
}
try{start();}catch(e){report('Rendu 3D indisponible : '+(e instanceof Error?e.message:String(e)));}
window.addEventListener('pagehide',e=>{stopAudio();if(e.persisted)return;stopped=true;cancelAnimationFrame(frameId);mq.removeEventListener('change',motionChanged);observer?.disconnect();visibilityObserver?.disconnect();document.removeEventListener('visibilitychange',invalidate);for(const type of ['input','change','click'])document.removeEventListener(type,invalidate);controls?.dispose();const materials=new Set(),geometries=new Set();scene?.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);materials.add(o.material);}});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();environment?.dispose();shadowTexture?.dispose();microTexture?.dispose();renderer?.dispose();if(url)URL.revokeObjectURL(url);if(ctx&&ctx.state!=='closed')void ctx.close();},{once:false});
