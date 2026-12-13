import * as THREE from 'three';
import {makePhysics} from './physics.mjs';
import {parseLevel,movement,initialState,advance,demoRows,groundHeight,reliefSurface} from './rules.mjs';
import {guideTarget,questState,makeSave,validateSave} from './world.mjs';
import {createCharacter,loadLocalCharacter} from './character.mjs';
import {createEnvironment,cameraShot,spatialTone} from './environment.mjs';
import {newEconomy,action,createTrace} from './simulation.mjs';
import {checkpoint,readCheckpoint,portableProject} from './project-bridge.mjs';
import {createEncounter,encounterStep} from './combat.mjs';
import {validateTimeline,sampleTimeline} from './cinematic.mjs';
import {catalog,exportAsset,download} from './assets.mjs';
import {makeBlenderPlan} from './blender-bridge.mjs';
import {studioCheckpoint,readStudioCheckpoint} from './studio-save.mjs';
import {createCombatTrace} from './combat-replay.mjs';
const status=document.querySelector('#status'),view=document.querySelector('#view');
async function boot(){
 let rows=demoRows,embedded=false,sessionSave=null,embeddedModel=null,embeddedProfile='flat';
 const embeddedData=document.getElementById('cm064-project-data');
 if(embeddedData){const data=JSON.parse(embeddedData.textContent);embeddedProfile=data.profile??'flat';parseLevel(data.rows,embeddedProfile);rows=data.rows;embedded=true;embeddedModel=data.playerAsset??null;sessionSave=data.checkpoint?JSON.stringify(data.checkpoint):null;document.getElementById('cm064-title').textContent=data.title;}
 else try{const candidate=JSON.parse(sessionStorage.getItem('cm064-world'));if(candidate){parseLevel(candidate);rows=candidate;}}catch{}
 const profile=embedded?embeddedProfile:new URLSearchParams(location.search).get('relief')==='1'?'relief-v1':'flat',saveKey=profile==='flat'?'cm064-save':'cm064-save-relief-v1';
 const saveText=value=>{if(embedded)sessionSave=value;else localStorage.setItem(saveKey,value);};
 const loadText=()=>embedded?sessionSave:localStorage.getItem(saveKey);
 const level=parseLevel(rows,profile),physics=await makePhysics(level),body=physics.body,ground=(x,z)=>groundHeight(level,x,z);
 const toggle=document.querySelector('#relief-mode');if(toggle){toggle.textContent=profile==='flat'?'Jouer avec relief':'Revenir au terrain plat';toggle.href=profile==='flat'?'?relief=1':'?';}

 const scene=new THREE.Scene();scene.background=new THREE.Color(0x101522);scene.fog=new THREE.Fog(0x101522,13,35);
 const camera=new THREE.PerspectiveCamera(54,1,.1,80),renderer=new THREE.WebGLRenderer({antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;view.append(renderer.domElement);
 const hemi=new THREE.HemisphereLight(0xbde9ff,0x242737,2.1);scene.add(hemi);
 const light=new THREE.DirectionalLight(0xffe6bf,2.8);light.position.set(6,12,4);light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.target.position.set(4,0,3);scene.add(light,light.target);
 const material=c=>new THREE.MeshStandardMaterial({color:c,roughness:.65});
 const wallMat=material(0x35485c),floorMat=material(0x233541);
 function box(x,y,z,w,h,d,mat){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);return m;}
 if(profile==='relief-v1'){
 const h=reliefSurface(level),vertices=[],indices=[];
 for(let z=0;z<h.size;z++)for(let x=0;x<h.size;x++){const i=z*h.size+x;vertices.push(x*.5-h.span/2,h.heights[i],z*.5-h.span/2);if(x<h.size-1&&z<h.size-1){const c=i+h.size;indices.push(i,c,i+1,i+1,c,c+1);}}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();const floor=new THREE.Mesh(g,floorMat);floor.position.set(h.centerX,0,h.centerZ);floor.receiveShadow=true;scene.add(floor);
 }else box((level.width-1)/2,-.12,(level.height-1)/2,level.width,.24,level.height,floorMat);
 const walls=level.walls.map(p=>box(p.x,1,p.z,1,2,1,wallMat));const environment=createEnvironment(scene,level,42);
 const grid=new THREE.GridHelper(Math.max(level.width,level.height),Math.max(level.width,level.height),0x466579,0x304756);grid.position.set((level.width-1)/2,.003,(level.height-1)/2);if(profile==='flat')scene.add(grid);else grid.geometry.dispose();
 // Decorative vegetation placed on wall tops: never changes physics or walkability.
 const mossGeo=new THREE.ConeGeometry(.18,.5,6),mossMat=material(0x54835e);
 for(const w of level.walls.filter((v,i)=>i%5===0)){const plant=new THREE.Mesh(mossGeo,mossMat);plant.position.set(w.x,2.25,w.z);scene.add(plant);}
 const crystalMat=new THREE.MeshStandardMaterial({color:0x70e9ff,emissive:0x176c83,metalness:.25,roughness:.25});
 const gems=new Map(level.crystals.map(c=>{const m=new THREE.Mesh(new THREE.OctahedronGeometry(.23),crystalMat);m.position.set(c.x,.6+ground(c.x,c.z),c.z);scene.add(m);return [c.id,m];}));
 const portal=box(level.exit.x,.025+ground(level.exit.x,level.exit.z),level.exit.z,.75,.05,.75,material(0xe26e60),false);
 const avatar=new THREE.Group(),torso=new THREE.Mesh(new THREE.CapsuleGeometry(.25,.7,6,12),material(0x81d8aa));torso.castShadow=true;avatar.add(torso);
 const eye=new THREE.Mesh(new THREE.SphereGeometry(.085,12,8),material(0x152832));eye.position.set(0,.27,.25);avatar.add(eye);scene.add(avatar);
 const character=createCharacter(),guideCharacter=createCharacter(0xe8c06a),guide=guideCharacter.root;
 avatar.remove(torso,eye);avatar.add(character.root);scene.add(guide);
 guide.position.set(level.spawn.x,.65+ground(level.spawn.x,level.spawn.z),level.spawn.z);
 let imported=null,guidePath=[],pathTick=-60,guideMoving=false;
 const notice=document.querySelector('#notice');
 const file=document.querySelector('#character-file');let loading=false;
 const applyCharacter=async source=>{if(loading||!source||imported)return;loading=true;try{const a=await loadLocalCharacter(source);avatar.remove(character.root);avatar.add(a.root);imported=a;const clip=a.clips.find(n=>/idle/i.test(n))??a.clips[0];if(clip)a.play(clip);notice.textContent='Personnage chargé · '+a.bones+' os · '+a.clips.length+' animations';file.disabled=true;}catch(e){notice.textContent='Import refusé : '+e.message;}finally{loading=false;}};
 file.onchange=()=>applyCharacter(file.files[0]);
 if(embeddedModel){try{if(typeof embeddedModel.base64!=='string'||embeddedModel.base64.length>700000)throw Error('Asset limit');const bytes=Uint8Array.from(atob(embeddedModel.base64),c=>c.charCodeAt(0));await applyCharacter(new File([bytes],'registered.glb',{type:'model/gltf-binary'}));}catch(e){notice.textContent='Ressource privée refusée : '+e.message;}}

 
 const keys=new Set(),allowed=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','KeyZ','KeyQ','Space','KeyC']);
 let state=initialState(),overview=false,clock=0,acc=0,last=performance.now(),audio=null;
 let economy=newEconomy(),trace=createTrace(36000),traceStart=null,encounter=null,combatTrace=null,attack=false,heal=false,cinema=null,cinemaStart=0;
 const enemies=new Map(),combatHud=document.querySelector('#combat-status'),gear=document.querySelector('#gear');
 const combatToggle=document.querySelector('#combat');
 function syncEncounter(){
 for(const c of enemies.values()){scene.remove(c.root);const g=new Set(),m=new Set();c.root.traverse(o=>{if(o.geometry)g.add(o.geometry);if(o.material)m.add(o.material);});g.forEach(v=>v.dispose());m.forEach(v=>v.dispose());}enemies.clear();
 combatToggle.disabled=!!encounter;document.querySelector('#export-trace').disabled=embedded||!!encounter&&!combatTrace;
 if(encounter){for(const e of encounter.enemies){const c=createCharacter(0xe27973);c.root.position.set(e.x,.65+ground(e.x,e.z),e.z);c.root.visible=e.hp>0;scene.add(c.root);enemies.set(e.id,c);}for(const o of gear.options)o.disabled=!encounter.unlocked.includes(o.value);gear.value=encounter.weapon;combatHud.textContent='PV '+encounter.hp+' · XP '+encounter.xp+' · potions '+encounter.potions+' · ennemis '+encounter.enemies.filter(e=>e.hp>0).length;}
 else{combatHud.textContent='';gear.value='staff';for(const o of gear.options)o.disabled=o.value!=='staff';}
 }
 combatToggle.onclick=()=>{if(encounter||state.won)return;try{const next=createEncounter(rows,level),start=studioCheckpoint(rows,level,state,body.translation(),economy,next,null);combatTrace=createCombatTrace(rows,start,physics.controllerState());encounter=next;attack=false;heal=false;syncEncounter();}catch(e){notice.textContent=e.message;}};
 document.querySelector('#attack').onclick=()=>attack=true;document.querySelector('#heal').onclick=()=>heal=true;
 const library=document.querySelector('#asset');for(const a of catalog){const o=document.createElement('option');o.value=a.id;o.textContent=a.name;library.append(o);}
 for(const [id,binary] of [['export-glb',true],['export-gltf',false]])document.querySelector('#'+id).onclick=async()=>{try{const v=await exportAsset(library.value,binary);download(binary?v:JSON.stringify(v),library.value+(binary?'.glb':'.gltf'),binary?'model/gltf-binary':'model/gltf+json');notice.textContent='Ressource exportée.';}catch(e){notice.textContent='Export refusé : '+e.message;}};
 const edit=document.querySelector('#timeline');
 const center=[(level.width-1)/2,0,(level.height-1)/2];
 edit.value=JSON.stringify([{time:0,position:[center[0]+5,7,center[2]+5],target:center,fov:54},{time:4,position:[center[0]-5,6,center[2]+3],target:center,fov:45},{time:8,position:[center[0],10,center[2]+5],target:center,fov:54}],null,2);
 document.querySelector('#play-cinema').onclick=()=>{try{cinema=validateTimeline(JSON.parse(edit.value));cinemaStart=performance.now();keys.clear();notice.textContent='Lecture cinématique.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#stop-cinema').onclick=()=>{cinema=null;camera.fov=54;camera.updateProjectionMatrix();};
 document.querySelector('#export-blender').onclick=async()=>{try{const keys=validateTimeline(JSON.parse(edit.value)),glb=await exportAsset(library.value,true),plan=await makeBlenderPlan(glb,keys);download(glb,library.value+'.glb','model/gltf-binary');download(JSON.stringify(plan,null,2),'blender-plan.json','application/json');notice.textContent='GLB et plan Blender exportés. Exécution Blender séparée.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#export-cinema').onclick=()=>{try{download(JSON.stringify(validateTimeline(JSON.parse(edit.value)),null,2),'camera-timeline.json','application/json');}catch(e){notice.textContent=e.message;}};
 
 const hudWorld=document.querySelector('#world-stats'),shop=document.querySelector('#shop'),quality=document.querySelector('#quality');
 const updateEconomy=()=>{shop.textContent='Pièces : '+economy.coins+' · Potions : '+economy.potions+' · Santé : '+economy.health;};
 document.querySelector('#buy').onclick=()=>{try{economy=action(economy,{type:'buy'});updateEconomy();notice.textContent='Potion achetée.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#export-trace').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(encounter?combatTrace.export({state,encounter}):{project:portableProject(rows,42,1,profile),start:traceStart,trace:trace.export()})],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='crystal-vault-trace.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 document.querySelector('#export-project').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(portableProject(rows,42,1,profile),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sklubot-world-3d.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 quality.onchange=()=>{renderer.setPixelRatio(quality.value==='low'?1:Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=quality.value!=='low';renderer.setSize(view.clientWidth,view.clientHeight,false);};
 updateEconomy();
 const unlock=()=>{try{if(!audio)audio=new AudioContext();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}};
 function tone(win){if(!audio||audio.state!=='running')return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=win?880:520;g.gain.setValueAtTime(.055,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.17);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.18);}
 addEventListener('keydown',e=>{if(e.target instanceof HTMLElement&&(e.target.matches('input,textarea,select')||e.target.isContentEditable))return;if(!allowed.has(e.code))return;e.preventDefault();unlock();if(e.code==='KeyC'&&!e.repeat)overview=!overview;keys.add(e.code);});
 addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>keys.clear());
 for(const b of document.querySelectorAll('[data-key]')){const k=b.dataset.key;b.addEventListener('pointerdown',e=>{e.preventDefault();unlock();b.setPointerCapture(e.pointerId);keys.add(k);});for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>keys.delete(k));}
 document.querySelector('#camera').onclick=()=>overview=!overview;
 document.querySelector('#reset').onclick=()=>location.reload();
 document.querySelector('#save').onclick=()=>{try{const save=studioCheckpoint(rows,level,state,body.translation(),economy,encounter,validateTimeline(JSON.parse(edit.value)));saveText(JSON.stringify(save));const field=document.getElementById('checkpoint-text');if(field)field.value=JSON.stringify(save);notice.textContent=embedded?'Partie sauvegardée pour cette session.':'Partie sauvegardée localement.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#load').onclick=()=>{try{const raw=loadText();if(!raw||raw.length>100000)throw Error('Sauvegarde absente ou invalide');const studio=readStudioCheckpoint(JSON.parse(raw),rows,level),saved=studio.base,save=saved.game;physics.restore(save.position);state=save.state;economy=saved.economy;updateEconomy();trace=createTrace(36000);traceStart=saved;encounter=studio.encounter;if(studio.timeline)edit.value=JSON.stringify(studio.timeline,null,2);cinema=null;camera.fov=54;camera.updateProjectionMatrix();attack=false;heal=false;combatTrace=encounter&&!state.won&&encounter.hp>0?createCombatTrace(rows,studio,physics.controllerState()):null;syncEncounter();keys.clear();for(const [id,g] of gems)g.visible=!state.inventory.includes(id);guide.position.set(level.spawn.x,.65+ground(level.spawn.x,level.spawn.z),level.spawn.z);guidePath=[];pathTick=-60;notice.textContent='Partie restaurée.';}catch(e){notice.textContent=e.message;}};
 
 function resize(){const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}addEventListener('resize',resize);resize();
 traceStart=checkpoint(rows,level,state,body.translation(),economy);
 if(embedded&&sessionSave){const field=document.getElementById('checkpoint-text');if(field)field.value=sessionSave;document.querySelector('#load').click();}
 const on=(...k)=>k.some(x=>keys.has(x));
 function step(){clock+=1/60;if(state.won||cinema||encounter?.hp===0)return;const m=movement(Number(on('ArrowRight','KeyD'))-Number(on('ArrowLeft','KeyA','KeyQ')),Number(on('ArrowDown','KeyS'))-Number(on('ArrowUp','KeyW','KeyZ')));
 const jump=on('Space');physics.step({x:m.x,z:m.z,jump});
 if(encounter){const command={attack,heal,equip:gear.value},position=body.translation(),e=encounterStep(rows,encounter,position,command);encounter=e.state;combatTrace?.record({x:m.x,z:m.z,jump},command,position,e.events);attack=false;heal=false;for(const n of encounter.enemies){const c=enemies.get(n.id);c.root.visible=n.hp>0;c.root.position.set(n.x,.65+ground(n.x,n.z),n.z);c.animate(clock,n.mode==='pursue'||n.mode==='retreat'||n.mode==='patrol');}for(const o of gear.options)o.disabled=!encounter.unlocked.includes(o.value);combatHud.textContent='PV '+encounter.hp+' · XP '+encounter.xp+' · potions '+encounter.potions+' · ennemis '+encounter.enemies.filter(e=>e.hp>0).length+(encounter.hp===0?' · Défaite':'');}
 const r=advance(level,state,body.translation());state=r.state;if(!encounter)trace.record({x:m.x,z:m.z,jump},body.translation());for(const e of r.events){if(e.type==='collect'){gems.get(e.id).visible=false;economy=action(economy,{type:'reward',id:e.id});updateEconomy();}try{spatialTone(audio,e.type==='collect'?gems.get(e.id).position:portal.position,camera,e.type==='win');}catch{tone(e.type==='win');}}if(m.x||m.z)avatar.rotation.y=Math.atan2(m.x,m.z);
 character.animate(clock,!!(m.x||m.z));
 if(imported){const desired=imported.clips.find(n=>(m.x||m.z?/walk|run/i:/idle/i).test(n));if(desired)imported.play(desired);imported.update(1/60);}
 if(!guidePath.length||(state.tick-pathTick>=30&&Math.abs(guide.position.x-Math.round(guide.position.x))<.001&&Math.abs(guide.position.z-Math.round(guide.position.z))<.001)){const gp={x:Math.round(guide.position.x),z:Math.round(guide.position.z)};guidePath=guideTarget(rows,gp,state.inventory).slice(1);pathTick=state.tick;}
 const next=guidePath[0];guideMoving=!!next;if(next){const dx=next.x-guide.position.x,dz=next.z-guide.position.z,d=Math.hypot(dx,dz);if(d<=.025){guide.position.x=next.x;guide.position.z=next.z;guidePath.shift();}else{guide.position.x+=dx/d*.025;guide.position.z+=dz/d*.025;guide.rotation.y=Math.atan2(dx,dz);}}guide.position.y=.65+ground(guide.position.x,guide.position.z);guideCharacter.animate(clock,guideMoving);
 }
 function frame(now){const dt=Math.min(.1,(now-last)/1000);acc+=dt;last=now;while(acc>=1/60){step();acc-=1/60;}
 const p=body.translation();avatar.position.set(p.x,p.y,p.z);for(const g of gems.values()){g.rotation.y=clock*1.3;g.position.y=.6+ground(g.position.x,g.position.z)+.08*Math.sin(clock*2);}
 
 const open=state.inventory.length===level.crystals.length;portal.material.color.setHex(open?0x57e6a1:0xe26e60);
 status.textContent=state.won?'Victoire ! Tous les cristaux récupérés.':('Inventaire : '+state.inventory.length+'/'+level.crystals.length+' · '+(open?'Sortie ouverte': 'Sortie verrouillée')+(Math.hypot(p.x-guide.position.x,p.z-guide.position.z)<2?' · Guide : '+questState(level,state).dialogue:''));
 const target=overview?new THREE.Vector3((level.width-1)/2,Math.max(level.width,level.height)*1.6,level.height*1.35):new THREE.Vector3(p.x+3.3,p.y+5,p.z+5.8);const look=overview?new THREE.Vector3((level.width-1)/2,0,(level.height-1)/2):new THREE.Vector3(p.x,p.y+.5,p.z);if(cinema){const t=(now-cinemaStart)/1000,k=sampleTimeline(cinema,t);camera.position.fromArray(k.position);camera.lookAt(new THREE.Vector3().fromArray(k.target));camera.fov=k.fov;camera.updateProjectionMatrix();if(t>=cinema.at(-1).time){cinema=null;camera.fov=54;camera.updateProjectionMatrix();}}else cameraShot(camera,target,look,overview?[]:walls,dt);const a=environment.update(Math.floor(clock*60),dt,light,hemi);hudWorld.textContent=(profile==='relief-v1'?'Relief physique · ':'')+Math.floor(a.hour)+' h · '+({clear:'Soleil',cloudy:'Nuages',rain:'Pluie'}[a.weather])+' · '+renderer.info.render.calls+' appels GPU';renderer.render(scene,camera);requestAnimationFrame(frame);}
 camera.position.set(level.spawn.x+3,6,level.spawn.z+6);requestAnimationFrame(frame);
}
boot().catch(err=>{console.error(err);status.textContent='Échec de démarrage du moteur 3D : '+String(err.message||err);});
