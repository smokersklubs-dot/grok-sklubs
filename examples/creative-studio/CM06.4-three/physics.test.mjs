import test from 'node:test';import assert from 'node:assert/strict';import RAPIER from '@dimforge/rapier3d-compat';
import {makePhysics,replayPhysics,addTerrainMesh} from './physics.mjs';
import {parseLevel,demoRows,initialState} from './rules.mjs';
import {checkpoint} from './project-bridge.mjs';import {newEconomy,createTrace} from './simulation.mjs';
const level=parseLevel(demoRows),idle={x:0,z:0,jump:false};
test('real Rapier floor, boundary wall and jump',async()=>{const p=await makePhysics(level);try{for(let i=0;i<60;i++)p.step(idle);assert.ok(p.position().y>.55&&p.position().y<.75);for(let i=0;i<120;i++)p.step({x:-1,z:0,jump:false});assert.ok(p.position().x>.7);const y=p.position().y;p.step(idle);let max=y;for(let i=0;i<90;i++)max=Math.max(max,p.step({...idle,jump:i===0}).y);assert.ok(max>y+.3);assert.ok(Math.abs(p.position().y-y)<.08);}finally{p.dispose();}});
test('physical replay re-executes inputs from initial checkpoint',async()=>{const p=await makePhysics(level);try{const start=checkpoint(demoRows,level,initialState(),p.position(),newEconomy()),t=createTrace(240);for(let i=0;i<240;i++){const input={x:i<60?1:i<120?-1:0,z:0,jump:i===150};t.record(input,p.step(input));}const result=await replayPhysics(demoRows,start,t.export());assert.equal(result.comparison.match,true,JSON.stringify(result.comparison));const bad=t.export();bad.frames[10].pose.x+=.1;assert.equal((await replayPhysics(demoRows,start,bad)).comparison.match,false);}finally{p.dispose();}});
test('physical terrain mesh supports falling body',async()=>{await RAPIER.init();const world=new RAPIER.World({x:0,y:-9.81,z:0});try{addTerrainMesh(world,[0,0,0,0,.4,0,0,0,0],3,6);const b=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,3,0));world.createCollider(RAPIER.ColliderDesc.ball(.2),b);for(let i=0;i<240;i++)world.step();assert.ok(b.translation().y>.3&&b.translation().y<1);}finally{world.free();}});

import {advance} from './rules.mjs';
import {guideTarget} from './world.mjs';
test('complete physical playthrough with route planner and replay',{timeout:30000},async()=>{
 const sim=await makePhysics(level),t=createTrace(10000),start=checkpoint(demoRows,level,initialState(),sim.position(),newEconomy());let state=initialState();
 try{
  for(let n=0;n<10&&!state.won;n++){
   const p=sim.position(),from={x:Math.round(p.x),z:Math.round(p.z)},path=guideTarget(demoRows,from,state.inventory);assert.ok(path.length,'No route to objective');
   for(const target of path){
    if(state.won)break;
    for(let k=0;k<35;k++){
     const now=sim.position(),dx=target.x-now.x,dz=target.z-now.z,d=Math.hypot(dx,dz);if(d<.012)break;
     const scale=Math.min(1,d/.045),input={x:dx/d*scale,z:dz/d*scale,jump:false};const next=sim.step(input);t.record(input,next);state=advance(level,state,next).state;if(state.won)break;
    }
    const now=sim.position();assert.ok(state.won||Math.hypot(now.x-target.x,now.z-target.z)<.06,'Physical movement blocked unexpectedly');
   }
  }
  assert.equal(state.won,true);assert.equal(state.inventory.length,level.crystals.length);
  const replay=await replayPhysics(demoRows,start,t.export());assert.equal(replay.comparison.match,true,JSON.stringify(replay.comparison));assert.deepEqual(replay.state,state);
 }finally{sim.dispose();}
});
