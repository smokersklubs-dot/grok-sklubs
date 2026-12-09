import {checkpoint,readCheckpoint} from './project-bridge.mjs';
import {createEncounter,equipment} from './combat.mjs';
import {validateTimeline} from './cinematic.mjs';
function fail(){throw Error('Invalid studio checkpoint');}
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validateEncounter(raw,rows,level){
 if(raw===null)return null;
 const template=createEncounter(rows,level),s=raw;
 if(!s||!int(s.tick,0,100000000)||!int(s.hp,0,100)||!int(s.xp,0,50)||!int(s.potions,0,1)||!int(s.lastAttack,-100,s.tick)||!Array.isArray(s.enemies)||s.enemies.length!==template.enemies.length||!Array.isArray(s.unlocked)||!Object.hasOwn(equipment,s.weapon))return fail();
 const cell=p=>p&&Number.isInteger(p.x)&&Number.isInteger(p.z)&&!!rows[p.z]?.[p.x]&&rows[p.z][p.x]!=='#'&&rows[p.z][p.x]!=='E';
 const enemies=s.enemies.map((e,i)=>{
  const t=template.enemies[i],rounded={x:Math.round(e?.x),z:Math.round(e?.z)};
  if(!e||e.id!==t.id||e.home?.x!==t.home.x||e.home?.z!==t.home.z||!Number.isFinite(e.x)||!Number.isFinite(e.z)||!cell(rounded)||!int(e.hp,0,50)||!int(e.nextAttack,0,s.tick+60)||!['patrol','pursue','attack','retreat','disabled'].includes(e.mode)||e.waypoint!==null&&!cell(e.waypoint))return fail();
  if(e.waypoint&&Math.abs(e.waypoint.x-e.x)+Math.abs(e.waypoint.z-e.z)>1.01)return fail();
  return {id:e.id,x:e.x,z:e.z,home:{...t.home},hp:e.hp,nextAttack:e.nextAttack,mode:e.mode,waypoint:e.waypoint?{x:e.waypoint.x,z:e.waypoint.z}:null};
 });
 const xp=enemies.filter(e=>e.hp===0).length*25,unlocked=['staff',...(xp>=25?['blade']:[]),...(xp>=50?['wand']:[])];
 if(s.xp!==xp||JSON.stringify(s.unlocked)!==JSON.stringify(unlocked)||!unlocked.includes(s.weapon))return fail();
 return {tick:s.tick,hp:s.hp,xp,weapon:s.weapon,unlocked,lastAttack:s.lastAttack,potions:s.potions,enemies};
}
export function studioCheckpoint(rows,level,state,position,economy,encounter,timeline){
 return readStudioCheckpoint({version:3,base:checkpoint(rows,level,state,position,economy),encounter,timeline},rows,level);
}
export function readStudioCheckpoint(raw,rows,level){
 if(raw?.version===1||raw?.version===2)return {version:3,base:readCheckpoint(raw,rows,level),encounter:null,timeline:null};
 if(raw?.version!==3)return fail();
 return {version:3,base:readCheckpoint(raw.base,rows,level),encounter:validateEncounter(raw.encounter,rows,level),timeline:raw.timeline===null?null:validateTimeline(raw.timeline)};
}
