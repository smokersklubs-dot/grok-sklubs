import {parseLevel,advance} from './rules.mjs';
import {makePhysics} from './physics.mjs';
import {readStudioCheckpoint} from './studio-save.mjs';
import {encounterStep,equipment} from './combat.mjs';
const validInput=v=>v&&[v.x,v.z].every(Number.isFinite)&&Math.hypot(v.x,v.z)<=1.000001&&typeof v.jump==='boolean';
const validCommand=c=>c&&typeof c.attack==='boolean'&&typeof c.heal==='boolean'&&typeof c.equip==='string'&&Object.hasOwn(equipment,c.equip);
const pose=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const ctrl=c=>c&&Number.isFinite(c.vy)&&c.vy>=-12&&c.vy<=4.2&&typeof c.grounded==='boolean'&&typeof c.jumpWas==='boolean';
export function createCombatTrace(rows,start,controller,max=6000){
 const level=parseLevel(rows,start?.base?.game?.profile??'flat'),initial=readStudioCheckpoint(start,rows,level);
 if(!initial.encounter||initial.base.game.state.won||initial.encounter.hp===0||!ctrl(controller)||!Number.isInteger(max)||max<1||max>18000)throw Error('Invalid combat trace start');
 const frames=[];let truncated=false;
 return {record(input,command,position,events){
  if(frames.length===max){truncated=true;return false;}
  if(!validInput(input)||!validCommand(command)||!pose(position)||!Array.isArray(events)||events.length>8||events.some(x=>!['hit','heal','defeated','damage'].includes(x)))throw Error('Invalid combat frame');
  frames.push({input:{x:input.x,z:input.z,jump:input.jump},command:{attack:command.attack,heal:command.heal,equip:command.equip},position:{x:position.x,y:position.y,z:position.z},events:[...events]});return true;
 },export(end){return {version:1,kind:'combat-physics',hz:60,rows:[...rows],start:structuredClone(initial),controller:{...controller},frames:structuredClone(frames),truncated,end:structuredClone(end)};}};
}
function sameState(a,b,tolerance){
 if(typeof a==='number'&&typeof b==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
 if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameState(a[k],b[k],tolerance));
}
export async function replayCombat(raw,tolerance=.001){
 if(!raw||raw.version!==1||raw.kind!=='combat-physics'||raw.hz!==60||raw.truncated!==false||!Array.isArray(raw.frames)||raw.frames.length<1||raw.frames.length>18000||!Number.isFinite(tolerance)||tolerance<0||tolerance>.01||!ctrl(raw.controller))throw Error('Invalid combat trace');
 const rows=raw.rows,level=parseLevel(rows,raw.start?.base?.game?.profile??'flat'),start=readStudioCheckpoint(raw.start,rows,level);
 if(!start.encounter||start.encounter.hp===0||start.base.game.state.won)throw Error('Invalid combat start');
 let state=start.base.game.state,encounter=start.encounter,maxError=0;
 const sim=await makePhysics(level,start.base.game.position);
 try{sim.restoreController(raw.controller);
 for(let i=0;i<raw.frames.length;i++){const f=raw.frames[i];if(state.won||encounter.hp===0||!validInput(f?.input)||!validCommand(f?.command)||!pose(f?.position)||!Array.isArray(f?.events))throw Error('Invalid combat frame');
 const p=sim.step(f.input),err=Math.hypot(p.x-f.position.x,p.y-f.position.y,p.z-f.position.z);maxError=Math.max(maxError,err);
 if(err>tolerance)return {match:false,reason:'position',tick:i,maxError};
 const e=encounterStep(rows,encounter,p,f.command);encounter=e.state;state=advance(level,state,p).state;
 if(JSON.stringify(e.events)!==JSON.stringify(f.events))return {match:false,reason:'events',tick:i,maxError};
 }
 const end={state,encounter};return {match:sameState(end,raw.end,tolerance),reason:sameState(end,raw.end,tolerance)?null:'final-state',maxError,ticks:raw.frames.length,end};
 }finally{sim.dispose();}
}
