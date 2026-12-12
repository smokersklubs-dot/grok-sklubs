import {describeCreativePlan,creativeOperations} from "../creative-plan.js";
import {checkView,fallbackText,postView} from "./viewcard.js";
import type {BuiltinTool} from "./tools.js";
export const creativePlanTools:BuiltinTool[]=[{
 spec:{name:"creative_plan",description:"Plan a cross-media creation and show ordered production steps in the current conversation. Planning only: does not install or invoke engines, access asset bytes, save projects, or spend money. Asset IDs are descriptive. Use for a user-requested creative project. Existing video/image/artifact tools or separately authorized connectors are needed for actual production.",inputSchema:{type:"object",properties:{title:{type:"string"},assets:{type:"array",maxItems:50,items:{type:"object",properties:{id:{type:"string"},kind:{type:"string",enum:["video","image","audio","vector","interface","model","game","brief"]},label:{type:"string"}},required:["id","kind","label"],additionalProperties:false}},steps:{type:"array",minItems:1,maxItems:40,items:{type:"object",properties:{id:{type:"string"},operation:{type:"string",enum:Object.keys(creativeOperations)},inputs:{type:"array",maxItems:12,items:{type:"string"}},outputId:{type:"string"},instruction:{type:"string"}},required:["id","operation","inputs","outputId","instruction"],additionalProperties:false}}},required:["title","assets","steps"],additionalProperties:false}},
 activity:"waiting",label:"Preparing creative production plan",group:"apps",
 async run(args,c){
  if(c.bot.userId!==c.user.id)return {content:"Creative plan not available.",isError:true};
  try{
   const result=describeCreativePlan({version:1,...args});
   const checked=checkView({title:result.plan.title,blocks:[{kind:"text",text:"Production plan only — no media generated, engine installed, or permissions granted."},{kind:"table",columns:["Step","Operation","Inputs","Output","State"],rows:result.plan.steps.map((s,i)=>[String(i+1),s.operation,s.inputs.join(", ")||"None",s.outputId,"Planned — not executed"])}]});
   if("error" in checked)return {content:"Creative plan could not be displayed.",isError:true};
   postView(c.bot,{type:"view",title:checked.title,blocks:checked.blocks,status:"shown",fallback:fallbackText(checked.title,checked.blocks,c.user.locale)},c.thread);
   return {content:JSON.stringify(result),summary:"Creative plan shown; no execution"};
  }catch{return {content:"Invalid creative plan. Check asset IDs, ordered dependencies and operation types. Nothing executed.",isError:true};}
 }
}];
