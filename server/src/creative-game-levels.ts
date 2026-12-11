export type GameLevel={title:string;map:string[]};
export type ExplorationGame={version:1;title:string;theme:"noir"|"ocean"|"forest";levels:GameLevel[]};
const invalid=():never=>{throw Error("Invalid exploration game");};
function exact(x:unknown,keys:string[]){if(!x||typeof x!=="object"||Array.isArray(x)||![Object.prototype,null].includes(Object.getPrototypeOf(x)))return invalid();const o=x as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function title(x:unknown){if(typeof x!=="string"||!x.trim()||x.length>100||/[\u0000-\u001f\u007f]/u.test(x))return invalid();return x;}
export function parseExplorationGame(raw:unknown):ExplorationGame{
 const o=exact(raw,["version","title","theme","levels"]);if(o.version!==1||!["noir","ocean","forest"].includes(o.theme as string)||!Array.isArray(o.levels)||o.levels.length<1||o.levels.length>8)return invalid();
 const levels=Array.from(o.levels,v=>{const l=exact(v,["title","map"]);if(!Array.isArray(l.map)||l.map.length<5||l.map.length>18)return invalid();const map=Array.from(l.map,row=>{if(typeof row!=="string"||!/^[#.SCE]{5,18}$/.test(row))return invalid();return row;});const width=map[0].length,height=map.length;if(map.some(r=>r.length!==width))return invalid();
 const tiles=map.join(""),start=tiles.indexOf("S"),exit=tiles.indexOf("E");if(start<0||exit<0||tiles.lastIndexOf("S")!==start||tiles.lastIndexOf("E")!==exit||(tiles.match(/C/g)?.length??0)<1||(tiles.match(/C/g)?.length??0)>20)return invalid();
 // Exit is locked until all collectibles are gathered: reach collectibles without crossing it.
 const seen=new Set([start]),queue=[start];while(queue.length){const p=queue.shift()!,x=p%width,y=Math.floor(p/width);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(nx<0||nx>=width||ny<0||ny>=height)continue;const q=ny*width+nx;if(!seen.has(q)&&tiles[q]!=="#"&&tiles[q]!=="E"){seen.add(q);queue.push(q);}}}
 if([...tiles].some((t,i)=>t==="C"&&!seen.has(i))||![...seen].some(p=>Math.abs(p%width-exit%width)+Math.abs(Math.floor(p/width)-Math.floor(exit/width))===1))throw Error("Level is not solvable");
 return {title:title(l.title),map};});
 return {version:1,title:title(o.title),theme:o.theme as ExplorationGame["theme"],levels};
}
