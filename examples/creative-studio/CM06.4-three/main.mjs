import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {parseLevel,movement,initialState,advance,demoRows} from './rules.mjs';
const status=document.querySelector('#status'),view=document.querySelector('#view');
async function boot(){
 await RAPIER.init();
 const level=parseLevel(demoRows),world=new RAPIER.World({x:0,y:-9.81,z:0});
 world.timestep=1/60;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x101522);scene.fog=new THREE.Fog(0x101522,13,35);
 const camera=new THREE.PerspectiveCamera(54,1,.1,80),renderer=new THREE.WebGLRenderer({antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;view.append(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xbde9ff,0x242737,2.1));
 const light=new THREE.DirectionalLight(0xffe6bf,2.8);light.position.set(6,12,4);light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.target.position.set(4,0,3);scene.add(light,light.target);
 const material=c=>new THREE.MeshStandardMaterial({color:c,roughness:.65});
 const wallMat=material(0x35485c),floorMat=material(0x233541);
 function box(x,y,z,w,h,d,mat,collide=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);if(collide)world.createCollider(RAPIER.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z));return m;}
 box((level.width-1)/2,-.12,(level.height-1)/2,level.width,.24,level.height,floorMat);
 for(const p of level.walls)box(p.x,1,p.z,1,2,1,wallMat);
 const grid=new THREE.GridHelper(Math.max(level.width,level.height),Math.max(level.width,level.height),0x466579,0x304756);grid.position.set((level.width-1)/2,.003,(level.height-1)/2);scene.add(grid);
 const crystalMat=new THREE.MeshStandardMaterial({color:0x70e9ff,emissive:0x176c83,metalness:.25,roughness:.25});
 const gems=new Map(level.crystals.map(c=>{const m=new THREE.Mesh(new THREE.OctahedronGeometry(.23),crystalMat);m.position.set(c.x,.6,c.z);scene.add(m);return [c.id,m];}));
 const portal=box(level.exit.x,.025,level.exit.z,.75,.05,.75,material(0xe26e60),false);
 const body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(level.spawn.x,.65,level.spawn.z));
 const collider=world.createCollider(RAPIER.ColliderDesc.capsule(.35,.25),body),controller=world.createCharacterController(.02);
 const avatar=new THREE.Group(),torso=new THREE.Mesh(new THREE.CapsuleGeometry(.25,.7,6,12),material(0x81d8aa));torso.castShadow=true;avatar.add(torso);
 const eye=new THREE.Mesh(new THREE.SphereGeometry(.085,12,8),material(0x152832));eye.position.set(0,.27,.25);avatar.add(eye);scene.add(avatar);
 const guide=new THREE.Mesh(new THREE.SphereGeometry(.16,12,8),material(0xe8c06a));scene.add(guide);
 const keys=new Set(),allowed=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','KeyZ','KeyQ','Space','KeyC']);
 let state=initialState(),vy=0,grounded=false,overview=false,jumpWas=false,clock=0,acc=0,last=performance.now(),audio=null;
 const unlock=()=>{try{if(!audio)audio=new AudioContext();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}};
 function tone(win){if(!audio||audio.state!=='running')return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=win?880:520;g.gain.setValueAtTime(.055,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.17);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.18);}
 addEventListener('keydown',e=>{if(!allowed.has(e.code))return;e.preventDefault();unlock();if(e.code==='KeyC'&&!e.repeat)overview=!overview;keys.add(e.code);});
 addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>keys.clear());
 for(const b of document.querySelectorAll('[data-key]')){const k=b.dataset.key;b.addEventListener('pointerdown',e=>{e.preventDefault();unlock();b.setPointerCapture(e.pointerId);keys.add(k);});for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>keys.delete(k));}
 document.querySelector('#camera').onclick=()=>overview=!overview;
 document.querySelector('#reset').onclick=()=>location.reload();
 function resize(){const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}addEventListener('resize',resize);resize();
 world.step();
 const on=(...k)=>k.some(x=>keys.has(x));
 function step(){clock+=1/60;if(state.won)return;const m=movement(Number(on('ArrowRight','KeyD'))-Number(on('ArrowLeft','KeyA','KeyQ')),Number(on('ArrowDown','KeyS'))-Number(on('ArrowUp','KeyW','KeyZ')));
 const jump=on('Space');if(jump&&!jumpWas&&grounded)vy=4.2;jumpWas=jump;vy=Math.max(-12,vy-9.81/60);
 controller.computeColliderMovement(collider,{x:m.x*2.7/60,y:vy/60,z:m.z*2.7/60});
 const v=controller.computedMovement(),p=body.translation();body.setNextKinematicTranslation({x:p.x+v.x,y:p.y+v.y,z:p.z+v.z});grounded=controller.computedGrounded();if(grounded&&vy<0)vy=0;if(vy>0&&v.y<vy/60-.001)vy=0;world.step();
 const r=advance(level,state,body.translation());state=r.state;for(const e of r.events){if(e.type==='collect')gems.get(e.id).visible=false;tone(e.type==='win');}if(m.x||m.z)avatar.rotation.y=Math.atan2(m.x,m.z);
 torso.scale.y=1+.025*Math.sin(clock*(m.x||m.z?13:3));
 }
 function frame(now){acc+=Math.min(.1,(now-last)/1000);last=now;while(acc>=1/60){step();acc-=1/60;}
 const p=body.translation();avatar.position.set(p.x,p.y,p.z);for(const g of gems.values()){g.rotation.y=clock*1.3;g.position.y=.6+.08*Math.sin(clock*2);}
 guide.position.set(level.spawn.x+.32,.42+.09*Math.sin(clock*2),level.spawn.z+.25);
 const open=state.inventory.length===level.crystals.length;portal.material.color.setHex(open?0x57e6a1:0xe26e60);
 status.textContent=state.won?'Victoire ! Tous les cristaux récupérés.':('Inventaire : '+state.inventory.length+'/'+level.crystals.length+' · '+(open?'Sortie ouverte': 'Sortie verrouillée')+(Math.hypot(p.x-guide.position.x,p.z-guide.position.z)<1?' · Guide : récupère les cristaux avant la sortie.':''));
 const target=overview?new THREE.Vector3(4,15,12):new THREE.Vector3(p.x+3.3,p.y+5,p.z+5.8);camera.position.lerp(target,.13);camera.lookAt(overview?new THREE.Vector3(4,0,3):new THREE.Vector3(p.x,.4,p.z));renderer.render(scene,camera);requestAnimationFrame(frame);}
 camera.position.set(level.spawn.x+3,6,level.spawn.z+6);requestAnimationFrame(frame);
}
boot().catch(err=>{console.error(err);status.textContent='Échec de démarrage du moteur 3D : '+String(err.message||err);});
