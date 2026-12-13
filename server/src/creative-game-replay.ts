import {createHash} from "node:crypto";
import {parseExplorationGame,type ExplorationGame} from "./creative-game-levels.js";
export const commands=["up","down","left","right","restart","next"] as const;
export type GameCommand=typeof commands[number];
export type GameState={level:number;player:number;tiles:string;steps:number;completedSteps:number;won:boolean};
export const explorationDigest=(game:unknown)=>createHash("sha256").update(JSON.stringify(parseExplorationGame(game))).digest("hex");
function load(game:ExplorationGame,level:number,completedSteps:number):GameState{
 const tiles=game.levels[level].map.join("");
 return {level,player:tiles.indexOf("S"),tiles:tiles.replace("S","."),steps:0,completedSteps,won:false};
}
export function stepExploration(game:ExplorationGame,state:GameState,command:GameCommand):GameState{
 if(command==="restart")return load(game,state.level,state.completedSteps);
 if(command==="next"){
  if(!state.won)return state;
  return state.level===game.levels.length-1?load(game,0,0):load(game,state.level+1,state.completedSteps+state.steps);
 }
 if(!commands.includes(command))throw Error("Invalid input");
 if(state.won)return state;
 const width=game.levels[state.level].map[0].length,height=game.levels[state.level].map.length;
 const delta={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[command],x=state.player%width+delta[0],y=Math.floor(state.player/width)+delta[1];
 if(x<0||x>=width||y<0||y>=height)return state;
 const player=y*width+x,tile=state.tiles[player];
 if(tile==="#"||tile==="E"&&state.tiles.includes("C"))return state;
 return {...state,player,steps:state.steps+1,tiles:tile==="C"?state.tiles.slice(0,player)+"."+state.tiles.slice(player+1):state.tiles,won:tile==="E"};
}
function parseInputs(raw:unknown):GameCommand[]{
 if(!Array.isArray(raw)||raw.length>2000||raw.some(x=>!commands.includes(x)))throw Error("Invalid replay input");
 return Array.from(raw) as GameCommand[];
}
export function recordExploration(raw:unknown,inputs:unknown){
 const game=parseExplorationGame(raw),actions=parseInputs(inputs),trace=[load(game,0,0)];
 for(const command of actions)trace.push(stepExploration(game,trace[trace.length-1],command));
 return {version:1 as const,gameDigest:explorationDigest(game),inputs:actions,tape:[] as number[],tapeUsed:0,trace};
}
export type ExplorationRecording=ReturnType<typeof recordExploration>;
const fields=["level","player","tiles","steps","completedSteps","won"] as const;
export function compareExplorationReplay(raw:unknown,inputs:unknown,candidate:unknown){
 const expected=recordExploration(raw,inputs);
 if(!candidate||typeof candidate!=="object"||Array.isArray(candidate))throw Error("Invalid candidate");
 const c=candidate as Record<string,unknown>;
 if(c.gameDigest!==expected.gameDigest||c.tapeUsed!==0||!Array.isArray(c.trace)||c.trace.length>2001)throw Error("Replay identity or random tape mismatch");
 if(c.trace.length!==expected.trace.length)return {matched:false,firstDifference:{path:"trace.length",expected:expected.trace.length,actual:c.trace.length},states:0};
 for(let i=0;i<expected.trace.length;i++){
  const a=expected.trace[i],b=c.trace[i];
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==fields.length)return {matched:false,firstDifference:{path:"trace["+i+"]",expected:"exact state fields",actual:"invalid state"},states:i};
  for(const field of fields)if(!Object.hasOwn(b,field)||a[field]!==b[field])return {matched:false,firstDifference:{path:"trace["+i+"]."+field,expected:a[field],actual:typeof b[field]==="string"?b[field].slice(0,324):typeof b[field]==="number"||typeof b[field]==="boolean"?b[field]:null},states:i};
 }
 return {matched:true,firstDifference:null,states:expected.trace.length,scope:"Exact native exploration state for supplied inputs only; no visual, physics or external-engine certification."};
}
