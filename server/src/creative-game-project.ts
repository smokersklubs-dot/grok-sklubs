import {createHash} from "node:crypto";
import {parseGameProduction,type GameProduction} from "./creative-game-production.js";
import {parseExplorationGame,type ExplorationGame} from "./creative-game-levels.js";
export type GameProject={version:1|2;revision:number;spec:GameProduction;game:ExplorationGame;profile?:"relief-v1"};
export function parseGameProject(raw:unknown):GameProject{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid project");
 const o=raw as Record<string,unknown>;
 if((Object.keys(o).length!==(Object.hasOwn(o,"profile")?5:4))||!["version","revision","spec","game"].every(k=>Object.hasOwn(o,k))||(o.version!==1&&o.version!==2)||typeof o.revision!=="number"||!Number.isSafeInteger(o.revision)||o.revision<1||o.revision>1000000)throw Error("Invalid revision");
 const spec=parseGameProduction(o.spec),game=parseExplorationGame(o.game);
 if(spec.title!==game.title||spec.revision!==o.revision)throw Error("Project does not match exploration slice");
 if(o.version===1&&spec.dimension!=="2d")throw Error("Version 1 requires 2D");
 if(o.version===2){
  if(spec.dimension!=="3d"||!["three-js","godot"].includes(spec.engine)||game.levels.length!==1)throw Error("Version 2 requires one 3D grid level and a supported engine");
  const map=game.levels[0].map;
  if(map.some((row,y)=>row[0]!=="#"||row.at(-1)!=="#"||((y===0||y===map.length-1)&&/[^#]/.test(row))))throw Error("3D level must be enclosed");
 }
 if(Object.hasOwn(o,"profile")&&(o.profile!=="relief-v1"||o.version!==2||spec.engine!=="three-js"))throw Error("Relief requires version 2 Three.js");
 return {version:o.version,revision:o.revision,spec,game,...(o.profile==="relief-v1"?{profile:"relief-v1" as const}:{})};
}
export const projectDigest=(raw:unknown)=>createHash("sha256").update(JSON.stringify(parseGameProject(raw))).digest("hex");
export function editGameLevels(raw:unknown,expectedRevision:unknown,expectedDigest:unknown,edits:unknown){
 const p=parseGameProject(raw);
 if(p.revision!==expectedRevision||projectDigest(p)!==expectedDigest)throw Error("Project changed");
 if(!Array.isArray(edits)||edits.length<1||edits.length>100)throw Error("Invalid edits");
 const seen=new Set<string>();
 for(const e of edits){
  if(!e||typeof e!=="object"||Array.isArray(e)||Object.keys(e).length!==4||!["level","x","y","tile"].every(k=>Object.hasOwn(e,k)))throw Error("Invalid edit");
  const {level,x,y,tile}=e;
  if(![level,x,y].every(Number.isSafeInteger)||level<0||level>=p.game.levels.length||y<0||y>=p.game.levels[level].map.length||x<0||x>=p.game.levels[level].map[y].length||typeof tile!=="string"||! /^[#.SCE]$/.test(tile))throw Error("Invalid tile");
  const key=level+":"+x+":"+y;if(seen.has(key))throw Error("Duplicate tile edit");seen.add(key);
  const rows=p.game.levels[level].map,row=rows[y];rows[y]=row.slice(0,x)+tile+row.slice(x+1);
 }
 // Validate the entire batch after applying it, allowing a spawn or exit to move atomically.
 return parseGameProject({...p,revision:p.revision+1,spec:{...p.spec,revision:p.revision+1}});
}

/** Register inspected metadata only. The caller must independently verify actual bytes and obtain owner rights confirmation. */
export function registerGameAsset(raw:unknown,expectedRevision:unknown,expectedDigest:unknown,asset:unknown){
 const p=parseGameProject(raw);
 if(p.revision!==expectedRevision||projectDigest(p)!==expectedDigest)throw Error("Project changed");
 if(!asset||typeof asset!=="object"||Array.isArray(asset))throw Error("Invalid asset");
 const a=asset as Record<string,unknown>;
 if(Object.keys(a).length!==4||!["id","description","sha256","rights"].every(k=>Object.hasOwn(a,k))||typeof a.id!=="string"||p.spec.assets.some(x=>x.id===a.id||x.sha256===a.sha256)||!["original","licensed"].includes(a.rights as string))throw Error("Invalid or duplicate asset");
 return parseGameProject({...p,revision:p.revision+1,spec:{...p.spec,revision:p.revision+1,assets:[...p.spec.assets,{...a,kind:"mesh",status:"approved"}]}});
}
