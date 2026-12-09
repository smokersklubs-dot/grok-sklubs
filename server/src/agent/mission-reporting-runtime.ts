import {db} from "../db.js";
import {bots,paused,type BotRecord} from "../store.js";
import {boards,missionActor} from "./mission-board-tools.js";
import {enqueue,isBusy,isPaused,hostedHoldsBot} from "./loop.js";
import {checkpoints} from "./spend.js";
import {capHolds} from "../usagecaps.js";
import {getLive} from "../bus.js";
import {createMissionReporting} from "./mission-reporting.js";
import {readCentralAdmission} from "./mission-resource-policy.js";
import {readOrchestratorConfig,orchestratorRequest} from "../contabo-orchestrator.js";
import type {BuiltinTool,ToolContext} from "./tools.js";
export const reporting=createMissionReporting(db);
const active=()=>process.env.MA03_REPORTING_ENABLED==="1";
function primary(bot:BotRecord,board:string){
 if(bots.primary(bot.userId)?.id!==bot.id||bot.disabledTools.includes("team"))return false;
 try{const brief=boards.briefing({owner:bot.userId,bot:bot.id,generation:bot.generation},board);return brief.closed===null;}catch{return false;}
}
export function reportWakeAllowed(bot:BotRecord,ref:{board:string;batch:string;generation:number},queueId:number|null){
 return queueId!==null&&active()&&primary(bot,ref.board)&&reporting.allowed(ref.board,ref.batch,bot.id,bot.generation,queueId)&&ref.generation===bot.generation;
}
// Existing scheduler and bot_queue; no new model, worker, provider or free-standing timer.
let sweeping=false;
export async function sweepMissionReports(){
 if(!active()||sweeping)return;
 const candidates=reporting.candidates();if(!candidates.length)return;
 sweeping=true;
 try {
  // Read only the existing private central API. No new reservation or worker is created.
  const config=readOrchestratorConfig(process.env);if(!config)return;
  const status=readCentralAdmission(await orchestratorRequest(config,"GET","/v1/capabilities",4000));
  if(!active()||!status.allowed)return;
  // Conservative single wake per sweep; the central scheduler remains the resource authority.
  for(const candidate of candidates){
  const b=bots.byId(candidate.lead);
  if(!b||b.userId!==candidate.owner||!primary(b,candidate.board)||isPaused(b)||isBusy(b.id)||paused.get(b.id)||getLive(b.id).awaiting||checkpoints.pendingFor(b.id)||hostedHoldsBot(b)||capHolds(b))continue;
  const batch=reporting.claim(candidate.board,b.id,b.generation);if(!batch)continue;
  try{enqueue(b.id,{kind:"system",text:"Important mission updates available. Call mission_supervisor_brief with mission "+batch.board+" and batch "+batch.id+". Summarize only the returned batch of material changes through entry "+batch.through_seq+" for the owner, with evidence and unresolved blockers. Do not copy raw logs or repeat ordinary progress. This notice is not authorization for new external actions. Do not repeat previous side effects.",missionReport:{board:batch.board,batch:batch.id,generation:b.generation},tainted:true,unattended:true,report:true},id=>reporting.queued(batch.id,id));}
  catch{reporting.uncertain(batch.id);}
  break;
 }
 }catch{/* Central unavailable/invalid: no unattended wake, entries remain on disk. */}finally{sweeping=false;}
}
export const missionReportingTools:BuiltinTool[]=[{
 spec:{name:"mission_reporting_set",description:"Primary coordinator: enable or disable automatic important-report wakeups for this open mission, with explicit owner approval. Server operator must enable the feature. This does not start specialist tasks.",inputSchema:{type:"object",properties:{mission:{type:"string",description:"Exact mission ID"},enabled:{type:"boolean"}},required:["mission","enabled"]}},
 activity:"messaging",label:"Configuring mission reports",audited:true,
 gate:a=>({key:"mission_reporting_set",title:"Allow {bot} to change automatic mission reporting?",reason:"Automatic briefings use the configured model and its existing quotas",source:"Private mission board",vars:{mission:String(a.mission??"").slice(0,100),mode:a.enabled===true?"on":"off"},note:"{mission} · {mode}",strict:true,once:true}),
 run:async(a,c:ToolContext)=>{try{const actor=missionActor(c),b=bots.byId(actor.bot);if(!b||typeof a.mission!=="string"||typeof a.enabled!=="boolean"||!primary(b,a.mission))throw Error("refused");if(a.enabled&&!active())return {content:"Automatic reporting is disabled by the server operator. Manual briefing remains available.",isError:true};reporting.set(a.mission,a.enabled);return {content:JSON.stringify({enabled:a.enabled}),summary:"Mission reporting preference saved"};}catch{return {content:"Mission reporting unavailable",isError:true};}}
}];
