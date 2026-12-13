import {memoryGameProject} from "../creative-game.js";
import {saveReactArtifact} from "../reactartifacts.js";
import {ReactArtifactError} from "../reactartifact-compiler.js";
import type {BuiltinTool} from "./tools.js";
export const creativeGameTools:BuiltinTool[]=[{
 spec:{name:"creative_memory_game",description:"Create a playable private memory matching game inside the chat using the existing React artifact runtime. Configure title, difficulty, colors and reproducible layout. No external game engine, network or paid provider. The project is editable with existing artifact_react tools. For a different game use the existing React artifact creator; do not claim Godot or Phaser is installed.",inputSchema:{type:"object",properties:{title:{type:"string",maxLength:100},pairs:{type:"integer",minimum:3,maximum:12},theme:{type:"string",enum:["ocean","forest","violet"]},seed:{type:"integer",minimum:0,maximum:2147483647}},required:["title","pairs","theme","seed"],additionalProperties:false}},
 activity:"saving",group:"pages",audited:true,label:"Creating a playable memory game",
 async run(args,c){
  if(c.bot.userId!==c.user.id||c.signal.aborted)return {content:"Game unavailable.",isError:true};
  try{
   const input=memoryGameProject(args);
   const saved=await saveReactArtifact(input,c);
   return {content:`Game artifact ${saved.name}, version ${saved.versionId}. ${saved.content} Compilation completed; browser playability still needs verification. Read and edit its source through the existing artifact tools.`,summary:input.title};
  }catch(e){if(e instanceof ReactArtifactError)return {content:JSON.stringify({error:e.message,diagnostics:e.diagnostics}),isError:true};return {content:"Game could not be created. Check configuration and storage.",isError:true};}
 }
}];
