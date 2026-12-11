import RAPIER from '@dimforge/rapier3d-compat';
import {parseLevel,advance,reliefSurface,groundHeight} from './rules.mjs';
import {readCheckpoint} from './project-bridge.mjs';
import {createTrace,compareTraces} from './simulation.mjs';
export async function makePhysics(level,start={...level.spawn,y:.65+groundHeight(level,level.spawn.x,level.spawn.z)}){
 await RAPIER.init();
 const world=new RAPIER.World({x:0,y:-9.81,z:0});world.timestep=1/60;
 const staticBox=(x,y,z,w,h,d)=>world.createCollider(RAPIER.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z));
 if(level.profile==='relief-v1'){const h=reliefSurface(level);addTerrainMesh(world,h.heights,h.size,h.span).setTranslation({x:h.centerX,y:0,z:h.centerZ});}
 else staticBox((level.width-1)/2,-.12,(level.height-1)/2,level.width,.24,level.height);
 for(const p of level.walls)staticBox(p.x,1,p.z,1,2,1);
 const body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x,start.y,start.z));
 const collider=world.createCollider(RAPIER.ColliderDesc.capsule(.35,.25),body),controller=world.createCharacterController(.02);
 if(level.profile==='relief-v1')controller.enableSnapToGround(.15);
 let vy=0,grounded=false,jumpWas=false,closed=false;world.step();
 return {world,body,step(input){
   if(closed||!input||![input.x,input.z].every(Number.isFinite)||Math.hypot(input.x,input.z)>1.000001||typeof input.jump!=='boolean')throw Error('Invalid physics input');
   if(input.jump&&!jumpWas&&grounded)vy=4.2;jumpWas=input.jump;vy=Math.max(-12,vy-9.81/60);
   controller.computeColliderMovement(collider,{x:input.x*2.7/60,y:vy/60,z:input.z*2.7/60});
   const v=controller.computedMovement(),p=body.translation();body.setNextKinematicTranslation({x:p.x+v.x,y:p.y+v.y,z:p.z+v.z});
   grounded=controller.computedGrounded();if(grounded&&vy<0)vy=0;if(vy>0&&v.y<vy/60-.001)vy=0;world.step();return this.position();
 },position(){const p=body.translation();return {x:p.x,y:p.y,z:p.z};},controllerState(){return {vy,grounded,jumpWas};},restoreController(raw){if(!raw||!Number.isFinite(raw.vy)||raw.vy< -12||raw.vy>4.2||typeof raw.grounded!=='boolean'||typeof raw.jumpWas!=='boolean')throw Error('Invalid controller state');vy=raw.vy;grounded=raw.grounded;jumpWas=raw.jumpWas;},restore(p){body.setTranslation(p,true);body.setNextKinematicTranslation(p);vy=0;grounded=false;jumpWas=false;world.step();},dispose(){if(!closed){closed=true;world.removeCharacterController(controller);world.free();}}};
}
export async function replayPhysics(rows,start,trace){
 const level=parseLevel(rows,start?.game?.profile??start?.profile??'flat'),checkpoint=readCheckpoint(start,rows,level);
 if(!trace||trace.version!==1||trace.hz!==60||trace.truncated!==false||!Array.isArray(trace.frames)||trace.frames.length<1||trace.frames.length>36000)throw Error('Incomplete physics trace');
 if(checkpoint.game.state.won)throw Error('Replay starts after victory');
 const sim=await makePhysics(level,checkpoint.game.position),recorded=createTrace(trace.frames.length);let state=checkpoint.game.state;
 try{for(const frame of trace.frames){if(state.won)throw Error('Input after victory');const p=sim.step(frame.input);recorded.record(frame.input,p);state=advance(level,state,p).state;}return {comparison:compareTraces(trace,recorded.export()),state,trace:recorded.export()};}finally{sim.dispose();}
}
// Separate testable physical terrain surface; not yet enabled in the flat-maze game.
export function addTerrainMesh(world,heights,size,span){
 if(!Number.isInteger(size)||size<2||size>129||!Array.isArray(heights)||heights.length!==size*size||heights.some(h=>!Number.isFinite(h)||Math.abs(h)>100)||!Number.isFinite(span)||span<=0||span>1000)throw Error('Invalid terrain');
 const vertices=new Float32Array(size*size*3),indices=[];
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){const i=z*size+x;vertices[i*3]=(x/(size-1)-.5)*span;vertices[i*3+1]=heights[i];vertices[i*3+2]=(z/(size-1)-.5)*span;if(x<size-1&&z<size-1){const a=i,c=i+size;indices.push(a,c,a+1,a+1,c,c+1);}}
 return world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,new Uint32Array(indices)));
}
