import RAPIER from '@dimforge/rapier3d-compat';
import {addTerrainMesh} from './physics.mjs';
export const terrainSize=33,terrainSpan=16;
export function terrainHeights(){return Array.from({length:terrainSize**2},(_,i)=>{const x=(i%terrainSize)/(terrainSize-1)*terrainSpan-terrainSpan/2,z=Math.floor(i/terrainSize)/(terrainSize-1)*terrainSpan-terrainSpan/2;return .9*Math.sin(x*.32)+.55*Math.cos(z*.32);});}
export async function makeTerrain(){
 await RAPIER.init();const world=new RAPIER.World({x:0,y:-9.81,z:0});world.timestep=1/60;
 const heights=terrainHeights();addTerrainMesh(world,heights,terrainSize,terrainSpan);
 const body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0,2,0));
 const collider=world.createCollider(RAPIER.ColliderDesc.capsule(.35,.25),body),c=world.createCharacterController(.02);c.enableSnapToGround(.25);let vy=0,ground=false,was=false;
 world.step();
 return {heights,position(){return body.translation();},step(x,z,jump=false){
 if(![x,z].every(Number.isFinite)||Math.hypot(x,z)>1.00001||typeof jump!=='boolean')throw Error('Invalid movement');
 if(jump&&!was&&ground)vy=4;was=jump;vy=Math.max(-12,vy-9.81/60);const p=body.translation(),dx=Math.max(-7.3,Math.min(7.3,p.x+x*.045))-p.x,dz=Math.max(-7.3,Math.min(7.3,p.z+z*.045))-p.z;
 c.computeColliderMovement(collider,{x:dx,y:vy/60,z:dz});const d=c.computedMovement();body.setNextKinematicTranslation({x:p.x+d.x,y:p.y+d.y,z:p.z+d.z});ground=c.computedGrounded();if(ground&&vy<0)vy=0;world.step();return body.translation();
 },dispose(){world.removeCharacterController(c);world.free();}};
}
