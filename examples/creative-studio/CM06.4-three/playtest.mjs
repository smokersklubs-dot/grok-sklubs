import {parseLevel,advance,initialState,demoRows} from './rules.mjs';
import {generateWorld,guideTarget} from './world.mjs';
import {makePhysics,replayPhysics} from './physics.mjs';
import {createTrace,newEconomy} from './simulation.mjs';
import {checkpoint} from './project-bridge.mjs';
export function scenarios(count=8,seed=0){
 if(!Number.isInteger(count)||count<1||count>32||!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw Error('Invalid campaign');
 return [{id:'reference',rows:demoRows},...Array.from({length:count},(_,i)=>({id:'seed-'+((seed+i)>>>0),rows:generateWorld((seed+i)>>>0,7+(i%6)*2)}))];
}
export async function playtest(rows,{maxTicks=18000,signal,profile='flat'}={}){
 if(!Number.isInteger(maxTicks)||maxTicks<1||maxTicks>36000)throw Error('Invalid tick budget');
 const level=parseLevel(rows,profile),sim=await makePhysics(level),t=createTrace(maxTicks);let state=initialState(),ticks=0;
 const start=checkpoint(rows,level,state,sim.position(),newEconomy());
 const result=(status,reason)=>({status,reason,ticks,inventory:state.inventory.length,required:level.crystals.length,position:sim.position(),trace:t.export(),start});
 try{
 for(let objective=0;objective<=level.crystals.length&&!state.won;objective++){
  const p=sim.position(),path=guideTarget(rows,{x:Math.round(p.x),z:Math.round(p.z)},state.inventory);
  if(!path.length)return result('failed','no-route');
  for(const target of path){
   for(let k=0;k<40&&!state.won;k++){
    if(signal?.aborted)return result('cancelled','abort');if(ticks>=maxTicks)return result('failed','tick-budget');
    const now=sim.position(),dx=target.x-now.x,dz=target.z-now.z,d=Math.hypot(dx,dz);if(d<.012)break;
    const scale=Math.min(1,d/.045),input={x:dx/d*scale,z:dz/d*scale,jump:false};
    const next=sim.step(input);t.record(input,next);ticks++;state=advance(level,state,next).state;
   }
   const now=sim.position();if(!state.won&&Math.hypot(now.x-target.x,now.z-target.z)>=.06)return result('failed','blocked-waypoint');
   if(state.won)break;
  }
 }
 if(!state.won)return result('failed','objective-not-completed');
 const out=result('passed',null),replay=await replayPhysics(rows,start,out.trace);
 return {...out,status:replay.comparison.match&&replay.state.won?'passed':'failed',reason:replay.comparison.match&&replay.state.won?null:'replay-divergence',comparison:replay.comparison};
 }finally{sim.dispose();}
}
export async function campaign(cases,{maxTicks=18000,signal}={}){
 if(!Array.isArray(cases)||cases.length<1||cases.length>33)throw Error('Invalid campaign');
 const results=[];for(const c of cases){if(signal?.aborted)break;try{const x=await playtest(c.rows,{maxTicks,signal});const {trace,start,...summary}=x;results.push({id:c.id,...summary,...(x.status==='failed'?{evidence:{rows:c.rows,start,trace}}:{})});}catch(e){results.push({id:c.id,status:'failed',reason:'exception',message:String(e.message).slice(0,200)});}}
 return {version:1,total:cases.length,executed:results.length,passed:results.filter(x=>x.status==='passed').length,failed:results.filter(x=>x.status==='failed').length,complete:results.length===cases.length&&results.every(x=>x.status==='passed'),results};
}
