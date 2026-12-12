import {bots,randomToken} from "../store.js";
import {RateWindow} from "../hardening.js";
import {publishPage} from "./pagetools.js";
import {computePlanHtml,prepareConversationCompute} from "../creative-compute-conversation.js";
import type {BuiltinTool} from "./tools.js";
const rate=new RateWindow(4,60000);
// Disabled unless explicitly enabled by operator; no dispatch capability exists.
export function creativeComputeConversationTools():BuiltinTool[]{
 if(process.env.CM07_CONVERSATION_ENABLED!=="1")return [];
 return [{
  spec:{name:"creative_compute_prepare",description:"Prepare a private CM07 creation plan for a simple structured scene and display a browser capability check. Does not execute a solver, reserve resources, submit a queue job, generate a model/video or spend money. For existing GLB use creative_three_preview; for typed game projects use existing game tools. Explain limitations. No arbitrary code or files.",inputSchema:{type:"object",properties:{operation:{type:"string",enum:["preview","web-export","blender-cloth","nedo-cloth","blender-render","godot-export"]},shape:{type:"string",enum:["sphere","cube","torus"]},color:{type:"string",pattern:"^#[a-fA-F0-9]{6}$"},size:{type:"integer",minimum:128,maximum:512,multipleOf:2},frames:{type:"integer",minimum:2,maximum:24},format:{type:"string",enum:["glb","gltf","obj","fbx"]}},required:["operation","shape","color","size","frames","format"],additionalProperties:false}},
  group:"pages",activity:"saving",label:"Preparing private creative compute plan",audited:true,
  gate:()=>({key:"creative_compute_prepare",title:"Allow {bot} to save a private creative plan?",reason:"Save a structured plan and local capability checker in this conversation",source:"Creative Studio",vars:{},strict:true,once:true}),
  async run(a,c){
   try{
    const bot=bots.byId(c.bot.id);
    if(c.signal.aborted||c.tainted||c.bot.userId!==c.user.id||!bot||bot.userId!==c.user.id||bot.generation!==c.bot.generation||rate.over(c.user.id)||!["user","member","resume"].includes(c.origin??""))throw Error("not available");
    const plan=prepareConversationCompute(a);
    const saved=publishPage({name:"artifact-compute-"+randomToken(12),title:"Creative Studio — plan",html:computePlanHtml(a),visibility:"private",files:[]},c,true);
    if(saved.isError)return saved;
    return {content:JSON.stringify({...plan,artifact:saved.content}),summary:"Private creative plan — execution not started"};
   }catch{return {isError:true,content:"Creative plan unavailable. No compute job was launched."};}
  }
 }];
}
