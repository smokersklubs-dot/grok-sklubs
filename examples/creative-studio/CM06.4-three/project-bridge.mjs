import {parseLevel} from './rules.mjs';
import {makeSave,validateSave} from './world.mjs';
import {newEconomy,action} from './simulation.mjs';
export function checkpoint(rows,level,state,position,economy){
 return readCheckpoint({version:2,game:makeSave(rows,level,state,position),economy},rows,level);
}
export function readCheckpoint(raw,rows,level){
 if(raw?.version===1){const game=validateSave(raw,rows,level);let economy=newEconomy();for(const id of game.state.inventory)economy=action(economy,{type:'reward',id});return {version:2,game,economy};}
 if(raw?.version!==2)throw Error('Unsupported checkpoint');
 const game=validateSave(raw.game,rows,level),e=raw.economy,ids=game.state.inventory;
 // v2 currently supports reward and purchase only in the actual game.
 if(!e||!Array.isArray(e.rewarded)||e.rewarded.length!==ids.length||new Set(e.rewarded).size!==ids.length||e.rewarded.some(id=>!ids.includes(id))||!Number.isInteger(e.potions)||e.potions<0||e.potions>5||!Number.isInteger(e.coins)||e.coins<0||e.coins!==5*ids.length-10*e.potions||e.health!==100||e.lastAttack!==-60)throw Error('Invalid economy checkpoint');
 return {version:2,game,economy:{coins:e.coins,potions:e.potions,health:100,rewarded:[...e.rewarded],lastAttack:-60}};
}
export function portableProject(rows,seed=42,revision=1,profile='flat'){
 const l=parseLevel(rows,profile);if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295||!Number.isSafeInteger(revision)||revision<1||revision>1000000)throw Error('Invalid project metadata');
 return {version:1,kind:'sklubot-world-3d',revision,seed,...(l.profile?{profile:l.profile}:{}),rows:[...rows],dimension:'3d',size:{width:l.width,height:l.height},targets:[{engine:'three-js',status:'source-available-unqualified'},{engine:'godot',status:'adapter-required'},{engine:'unity',status:'adapter-required'},{engine:'unreal',status:'adapter-required'}]};
}
