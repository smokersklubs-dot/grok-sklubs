import {parseGameProject} from "./creative-game-project.js";
const fail=():never=>{throw Error("Invalid private checkpoint");};
// Server stores only bounded JSON data. Studio's existing readStudioCheckpoint performs complete gameplay validation
// before applying it. This is not trusted game execution evidence or an anti-cheat attestation.
export function boundedGameCheckpoint(project:unknown,raw:unknown):Record<string,unknown>{
 const p=parseGameProject(project);if(p.version!==2||p.spec.engine!=="three-js")return fail();
 let nodes=0;function copy(v:unknown,depth=0):unknown{
  if(++nodes>12000||depth>16)return fail();
  if(v===null||typeof v==="boolean")return v;
  if(typeof v==="number"){if(!Number.isFinite(v)||Math.abs(v)>100000000)return fail();return v;}
  if(typeof v==="string"){if(v.length>2000)return fail();return v;}
  if(Array.isArray(v)){if(v.length>512)return fail();return v.map(x=>copy(x,depth+1));}
  if(!v||typeof v!=="object"||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();
  const keys=Object.keys(v);if(keys.length>64||keys.some(k=>! /^[A-Za-z0-9_-]{1,60}$/.test(k)||["__proto__","prototype","constructor"].includes(k)))return fail();
  const o=v as Record<string,unknown>;return Object.fromEntries(keys.map(k=>[k,copy(o[k],depth+1)]));
 }
 const result=copy(raw) as Record<string,unknown>;if(!result||Array.isArray(result)||result.version!==3||Object.keys(result).length!==4||!Object.hasOwn(result,"timeline")||!Object.hasOwn(result,"encounter"))return fail();
 const base=result.base as Record<string,unknown>|undefined,game=base?.game as Record<string,unknown>|undefined,state=game?.state as Record<string,unknown>|undefined,position=game?.position as Record<string,unknown>|undefined;
 if(base?.version!==2||game?.version!==1||(game.profile??"flat")!==(p.profile??"flat")||JSON.stringify(game.rows)!==JSON.stringify(p.game.levels[0].map)||!state||!Array.isArray(state.inventory)||typeof state.won!=="boolean"||!Number.isSafeInteger(state.tick)||!position||![position.x,position.y,position.z].every(x=>typeof x==="number"&&Number.isFinite(x))||Buffer.byteLength(JSON.stringify(result))>100000)return fail();
 return result;
}
