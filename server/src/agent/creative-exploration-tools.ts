import {parseExplorationGame} from "../creative-game-levels.js";
import {buildExplorationGame} from "../creative-game-exploration.js";
import {publishPage} from "./pagetools.js";
import {bots,rows,randomToken} from "../store.js";
import {storeBytes,checkLibraryUpload,botPathOf} from "../computer.js";
import {RateWindow} from "../hardening.js";
import type {BuiltinTool} from "./tools.js";
const rate=new RateWindow(6,60000);
export const creativeExplorationTools:BuiltinTool[]=[{
 spec:{name:"creative_exploration_game",description:"Create a playable offline multi-level exploration puzzle in a private conversation artifact, with a portable editable JSON level definition. Level maps use # wall, . floor, S start, C crystal, E exit. Each level must be solvable before saving. Use 1–8 distinct levels, 5–18 rows/columns, one start and exit and 1–20 crystals. Includes touch/keyboard movement, crystal collection, locked exit, next level, restart, and move counter. This is a bounded 2D game engine, not a 3D game or Phaser/Godot integration.",inputSchema:{type:"object",properties:{title:{type:"string",maxLength:100},theme:{type:"string",enum:["noir","ocean","forest"]},levels:{type:"array",minItems:1,maxItems:8,items:{type:"object",properties:{title:{type:"string",maxLength:100},map:{type:"array",minItems:5,maxItems:18,items:{type:"string",pattern:"^[#.SCE]{5,18}$"}}},required:["title","map"],additionalProperties:false}}},required:["title","theme","levels"],additionalProperties:false}},
 activity:"saving",group:"pages",audited:true,label:"Creating a playable exploration game",
 async run(a,c){
  const valid=()=>{const bot=bots.byId(c.bot.id);if(!bot||bot.userId!==c.user.id||c.bot.userId!==c.user.id||bot.generation!==c.bot.generation||c.signal.aborted)throw Error("Game unavailable");return bot;};
  try{
   valid();if(rate.over(c.user.id))return {content:"Game creation rate limited.",isError:true};
   const game=parseExplorationGame({version:1,...a}),r=buildExplorationGame(game),source=Buffer.from(JSON.stringify(game,null,2)),bot=valid();
   checkLibraryUpload(bot.id,source.length,true);
   const name="artifact-game-"+randomToken(12);
   const saved=publishPage({name,title:game.title,html:r.html,visibility:"private",files:[]},c,true);
   if(saved.isError)return saved;
   const file=storeBytes(bot.id,"games","exploration-game.json",source);
   rows.append(bot,{kind:"message",role:"assistant",text:"Editable game levels — revise the source to create a new game version.",attachments:[file]},c.thread||0);
   bots.bumpUnread(bot.id);
   return {content:JSON.stringify({name,artifact:saved.content,source:botPathOf(file.path),levels:game.levels.length,browserVerified:false}),summary:"Playable exploration game saved; browser qualification pending"};
  }catch{return {content:"Game could not be created. Check solvability and storage. A saved artifact may remain if source attachment failed.",isError:true};}
 }
}];
