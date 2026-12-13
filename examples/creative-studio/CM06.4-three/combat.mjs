import {route} from './world.mjs';
export const equipment=Object.freeze({staff:Object.freeze({damage:18,range:1.45,cooldown:30}),blade:Object.freeze({damage:28,range:1.15,cooldown:42}),wand:Object.freeze({damage:12,range:2.4,cooldown:24})});
const tile=(p)=>({x:Math.round(p.x),z:Math.round(p.z)});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function visible(rows,a,b){
 const n=Math.max(1,Math.ceil(dist(a,b)*12));
 for(let i=0;i<=n;i++){const f=i/n,x=Math.round(a.x+(b.x-a.x)*f),z=Math.round(a.z+(b.z-a.z)*f);if(!rows[z]?.[x]||rows[z][x]==='#')return false;}
 return true;
}
export function createEncounter(rows,level){
 const cells=[];for(let z=1;z<rows.length-1;z++)for(let x=1;x<rows[z].length-1;x++){if(rows[z][x]==='.'&&dist({x,z},level.spawn)>=3&&route(rows,level.spawn,{x,z}).length)cells.push({x,z});}
 const enemies=cells.sort((a,b)=>dist(b,level.spawn)-dist(a,level.spawn)).slice(0,2).map((p,i)=>({id:'sentinel-'+i,...p,home:{...p},hp:50,nextAttack:0,mode:'patrol',waypoint:null}));
 return {tick:0,hp:100,xp:0,weapon:'staff',unlocked:['staff'],lastAttack:-100,potions:1,enemies};
}
export function encounterStep(rows,old,player,command={}){
 if(![player.x,player.z].every(Number.isFinite)||!rows[tile(player).z]?.[tile(player).x]||rows[tile(player).z][tile(player).x]==='#')throw Error('Invalid encounter position');
 const s={...old,tick:old.tick+1,unlocked:[...old.unlocked],enemies:old.enemies.map(e=>({...e,home:{...e.home},waypoint:e.waypoint?{...e.waypoint}:null}))},events=[];
 if(s.hp===0)return {state:s,events};
 if(command.equip&&s.unlocked.includes(command.equip)&&Object.hasOwn(equipment,command.equip))s.weapon=command.equip;
 if(command.heal&&s.potions>0&&s.hp<100){s.potions--;s.hp=Math.min(100,s.hp+30);events.push('heal');}
 const w=equipment[s.weapon];
 if(command.attack&&s.tick-s.lastAttack>=w.cooldown){
  const e=s.enemies.filter(e=>e.hp>0&&dist(e,player)<=w.range&&visible(rows,e,player)).sort((a,b)=>dist(a,player)-dist(b,player))[0];
  if(e){s.lastAttack=s.tick;e.hp=Math.max(0,e.hp-w.damage);events.push('hit');if(!e.hp){s.xp+=25;events.push('defeated');if(s.xp>=25&&!s.unlocked.includes('blade'))s.unlocked.push('blade');if(s.xp>=50&&!s.unlocked.includes('wand'))s.unlocked.push('wand');}}
 }
 for(const e of s.enemies){
  if(e.hp===0){e.mode='disabled';continue;}const d=dist(e,player),seen=visible(rows,e,player);
  e.mode=e.hp<=12?'retreat':seen&&d<=1.05?'attack':seen&&d<=6?'pursue':'patrol';
  if(e.mode==='attack'){if(s.tick>=e.nextAttack&&s.hp>0){e.nextAttack=s.tick+60;s.hp=Math.max(0,s.hp-8);events.push('damage');}continue;}
  if(!e.waypoint){const target=e.mode==='pursue'?tile(player):e.home,path=route(rows,tile(e),target);e.waypoint=path[1]??null;}
  if(e.waypoint){const dx=e.waypoint.x-e.x,dz=e.waypoint.z-e.z,d=Math.hypot(dx,dz),step=.018;if(d<=step){e.x=e.waypoint.x;e.z=e.waypoint.z;e.waypoint=null;}else{e.x+=dx/d*step;e.z+=dz/d*step;}}
 }
 return {state:s,events};
}
