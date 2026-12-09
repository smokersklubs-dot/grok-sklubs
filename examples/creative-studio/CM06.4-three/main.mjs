import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {parseLevel,movement,initialState,advance,demoRows} from './rules.mjs';
import {guideTarget,questState,makeSave,validateSave} from './world.mjs';
import {createCharacter,loadLocalCharacter} from './character.mjs';
import {createEnvironment,cameraShot,spatialTone} from './environment.mjs';
import {newEconomy,action,createTrace} from './simulation.mjs';
import {checkpoint,readCheckpoint,portableProject} from './project-bridge.mjs';
const status=document.querySelector('#status'),view=document.querySelector('#view');
async function boot(){
 await RAPIER.init();
 let rows=demoRows;
 try{const candidate=JSON.parse(sessionStorage.getItem('cm064-world'));if(candidate){parseLevel(candidate);rows=candidate;}}catch{}
 const level=parseLevel(rows),world=new RAPIER.World({x:0,y:-9.81,z:0});
 world.timestep=1/60;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x101522);scene.fog=new THREE.Fog(0x101522,13,35);
 const camera=new THREE.PerspectiveCamera(54,1,.1,80),renderer=new THREE.WebGLRenderer({antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;view.append(renderer.domElement);
 const hemi=new THREE.HemisphereLight(0xbde9ff,0x242737,2.1);scene.add(hemi);
 const light=new THREE.DirectionalLight(0xffe6bf,2.8);light.position.set(6,12,4);light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.target.position.set(4,0,3);scene.add(light,light.target);
 const material=c=>new THREE.MeshStandardMaterial({color:c,roughness:.65});
 const wallMat=material(0x35485c),floorMat=material(0x233541);
 function box(x,y,z,w,h,d,mat,collide=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);if(collide)world.createCollider(RAPIER.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z));return m;}
 box((level.width-1)/2,-.12,(level.height-1)/2,level.width,.24,level.height,floorMat);
 const walls=level.walls.map(p=>box(p.x,1,p.z,1,2,1,wallMat));const environment=createEnvironment(scene,level,42);
 const grid=new THREE.GridHelper(Math.max(level.width,level.height),Math.max(level.width,level.height),0x466579,0x304756);grid.position.set((level.width-1)/2,.003,(level.height-1)/2);scene.add(grid);
 // Decorative vegetation placed on wall tops: never changes physics or walkability.
 const mossGeo=new THREE.ConeGeometry(.18,.5,6),mossMat=material(0x54835e);
 for(const w of level.walls.filter((v,i)=>i%5===0)){const plant=new THREE.Mesh(mossGeo,mossMat);plant.position.set(w.x,2.25,w.z);scene.add(plant);}
 const crystalMat=new THREE.MeshStandardMaterial({color:0x70e9ff,emissive:0x176c83,metalness:.25,roughness:.25});
 const gems=new Map(level.crystals.map(c=>{const m=new THREE.Mesh(new THREE.OctahedronGeometry(.23),crystalMat);m.position.set(c.x,.6,c.z);scene.add(m);return [c.id,m];}));
 const portal=box(level.exit.x,.025,level.exit.z,.75,.05,.75,material(0xe26e60),false);
 const body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(level.spawn.x,.65,level.spawn.z));
 const collider=world.createCollider(RAPIER.ColliderDesc.capsule(.35,.25),body),controller=world.createCharacterController(.02);
 const avatar=new THREE.Group(),torso=new THREE.Mesh(new THREE.CapsuleGeometry(.25,.7,6,12),material(0x81d8aa));torso.castShadow=true;avatar.add(torso);
 const eye=new THREE.Mesh(new THREE.SphereGeometry(.085,12,8),material(0x152832));eye.position.set(0,.27,.25);avatar.add(eye);scene.add(avatar);
 const character=createCharacter(),guideCharacter=createCharacter(0xe8c06a),guide=guideCharacter.root;
 avatar.remove(torso,eye);avatar.add(character.root);scene.add(guide);
 guide.position.set(level.spawn.x,.65,level.spawn.z);
 let imported=null,guidePath=[],pathTick=-60,guideMoving=false;
 const notice=document.querySelector('#notice');
 const file=document.querySelector('#character-file');let loading=false;
 file.onchange=async()=>{if(loading||!file.files[0]||imported)return;loading=true;try{const a=await loadLocalCharacter(file.files[0]);avatar.remove(character.root);avatar.add(a.root);imported=a;const clip=a.clips.find(n=>/idle/i.test(n))??a.clips[0];if(clip)a.play(clip);notice.textContent='Personnage chargé · '+a.bones+' os · '+a.clips.length+' animations';file.disabled=true;}catch(e){notice.textContent='Import refusé : '+e.message;}finally{loading=false;}};
 
 const keys=new Set(),allowed=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','KeyZ','KeyQ','Space','KeyC']);
 let state=initialState(),vy=0,grounded=false,overview=false,jumpWas=false,clock=0,acc=0,last=performance.now(),audio=null;
 let economy=newEconomy(),trace=createTrace(36000),traceStart=null;
 const hudWorld=document.querySelector('#world-stats'),shop=document.querySelector('#shop'),quality=document.querySelector('#quality');
 const updateEconomy=()=>{shop.textContent='Pièces : '+economy.coins+' · Potions : '+economy.potions+' · Santé : '+economy.health;};
 document.querySelector('#buy').onclick=()=>{try{economy=action(economy,{type:'buy'});updateEconomy();notice.textContent='Potion achetée.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#export-trace').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({project:portableProject(rows),start:traceStart,trace:trace.export()})],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='crystal-vault-trace.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 document.querySelector('#export-project').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(portableProject(rows),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sklubot-world-3d.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 quality.onchange=()=>{renderer.setPixelRatio(quality.value==='low'?1:Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=quality.value!=='low';renderer.setSize(view.clientWidth,view.clientHeight,false);};
 updateEconomy();
 const unlock=()=>{try{if(!audio)audio=new AudioContext();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}};
 function tone(win){if(!audio||audio.state!=='running')return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=win?880:520;g.gain.setValueAtTime(.055,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.17);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.18);}
 addEventListener('keydown',e=>{if(!allowed.has(e.code))return;e.preventDefault();unlock();if(e.code==='KeyC'&&!e.repeat)overview=!overview;keys.add(e.code);});
 addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>keys.clear());
 for(const b of document.querySelectorAll('[data-key]')){const k=b.dataset.key;b.addEventListener('pointerdown',e=>{e.preventDefault();unlock();b.setPointerCapture(e.pointerId);keys.add(k);});for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>keys.delete(k));}
 document.querySelector('#camera').onclick=()=>overview=!overview;
 document.querySelector('#reset').onclick=()=>location.reload();
 document.querySelector('#save').onclick=()=>{try{const save=checkpoint(rows,level,state,body.translation(),economy);localStorage.setItem('cm064-save',JSON.stringify(save));notice.textContent='Partie sauvegardée localement.';}catch(e){notice.textContent=e.message;}};
 document.querySelector('#load').onclick=()=>{try{const raw=localStorage.getItem('cm064-save');if(!raw||raw.length>20000)throw Error('Sauvegarde absente ou invalide');const saved=readCheckpoint(JSON.parse(raw),rows,level),save=saved.game;body.setTranslation(save.position,true);body.setNextKinematicTranslation(save.position);state=save.state;economy=saved.economy;updateEconomy();trace=createTrace(36000);traceStart=saved;vy=0;grounded=false;jumpWas=false;keys.clear();for(const [id,g] of gems)g.visible=!state.inventory.includes(id);guide.position.set(level.spawn.x,.65,level.spawn.z);guidePath=[];pathTick=-60;world.step();notice.textContent='Partie restaurée.';}catch(e){notice.textContent=e.message;}};
 
 function resize(){const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}addEventListener('resize',resize);resize();
 world.step();traceStart=checkpoint(rows,level,state,body.translation(),economy);
 const on=(...k)=>k.some(x=>keys.has(x));
 function step(){clock+=1/60;if(state.won)return;const m=movement(Number(on('ArrowRight','KeyD'))-Number(on('ArrowLeft','KeyA','KeyQ')),Number(on('ArrowDown','KeyS'))-Number(on('ArrowUp','KeyW','KeyZ')));
 const jump=on('Space');if(jump&&!jumpWas&&grounded)vy=4.2;jumpWas=jump;vy=Math.max(-12,vy-9.81/60);
 controller.computeColliderMovement(collider,{x:m.x*2.7/60,y:vy/60,z:m.z*2.7/60});
 const v=controller.computedMovement(),p=body.translation();body.setNextKinematicTranslation({x:p.x+v.x,y:p.y+v.y,z:p.z+v.z});grounded=controller.computedGrounded();if(grounded&&vy<0)vy=0;if(vy>0&&v.y<vy/60-.001)vy=0;world.step();
 const r=advance(level,state,body.translation());state=r.state;trace.record({x:m.x,z:m.z,jump},body.translation());for(const e of r.events){if(e.type==='collect'){gems.get(e.id).visible=false;economy=action(economy,{type:'reward',id:e.id});updateEconomy();}try{spatialTone(audio,e.type==='collect'?gems.get(e.id).position:portal.position,camera,e.type==='win');}catch{tone(e.type==='win');}}if(m.x||m.z)avatar.rotation.y=Math.atan2(m.x,m.z);
 character.animate(clock,!!(m.x||m.z));
 if(imported){const desired=imported.clips.find(n=>(m.x||m.z?/walk|run/i:/idle/i).test(n));if(desired)imported.play(desired);imported.update(1/60);}
 if(!guidePath.length||(state.tick-pathTick>=30&&Math.abs(guide.position.x-Math.round(guide.position.x))<.001&&Math.abs(guide.position.z-Math.round(guide.position.z))<.001)){const gp={x:Math.round(guide.position.x),z:Math.round(guide.position.z)};guidePath=guideTarget(rows,gp,state.inventory).slice(1);pathTick=state.tick;}
 const next=guidePath[0];guideMoving=!!next;if(next){const dx=next.x-guide.position.x,dz=next.z-guide.position.z,d=Math.hypot(dx,dz);if(d<=.025){guide.position.x=next.x;guide.position.z=next.z;guidePath.shift();}else{guide.position.x+=dx/d*.025;guide.position.z+=dz/d*.025;guide.rotation.y=Math.atan2(dx,dz);}}guideCharacter.animate(clock,guideMoving);
 }
 function frame(now){const dt=Math.min(.1,(now-last)/1000);acc+=dt;last=now;while(acc>=1/60){step();acc-=1/60;}
 const p=body.translation();avatar.position.set(p.x,p.y,p.z);for(const g of gems.values()){g.rotation.y=clock*1.3;g.position.y=.6+.08*Math.sin(clock*2);}
 
 const open=state.inventory.length===level.crystals.length;portal.material.color.setHex(open?0x57e6a1:0xe26e60);
 status.textContent=state.won?'Victoire ! Tous les cristaux récupérés.':('Inventaire : '+state.inventory.length+'/'+level.crystals.length+' · '+(open?'Sortie ouverte': 'Sortie verrouillée')+(Math.hypot(p.x-guide.position.x,p.z-guide.position.z)<2?' · Guide : '+questState(level,state).dialogue:''));
 const target=overview?new THREE.Vector3((level.width-1)/2,Math.max(level.width,level.height)*1.6,level.height*1.35):new THREE.Vector3(p.x+3.3,p.y+5,p.z+5.8);const look=overview?new THREE.Vector3((level.width-1)/2,0,(level.height-1)/2):new THREE.Vector3(p.x,p.y+.5,p.z);cameraShot(camera,target,look,overview?[]:walls,dt);const a=environment.update(Math.floor(clock*60),dt,light,hemi);hudWorld.textContent=Math.floor(a.hour)+' h · '+({clear:'Soleil',cloudy:'Nuages',rain:'Pluie'}[a.weather])+' · '+renderer.info.render.calls+' appels GPU';renderer.render(scene,camera);requestAnimationFrame(frame);}
 camera.position.set(level.spawn.x+3,6,level.spawn.z+6);requestAnimationFrame(frame);
}
boot().catch(err=>{console.error(err);status.textContent='Échec de démarrage du moteur 3D : '+String(err.message||err);});
