import { getLive } from "./bus.js";
import { q } from "./db.js";
import { bots, rows } from "./store.js";
import { boards } from "./agent/mission-board-tools.js";
import { ownsRunningQueue } from "./agent/loop.js";
import type { CommandMission } from "./commandtypes.js";

type Candidate={board:string;task:string;bot:string;lead:string;title:string;generation:number;queue_id:number;trigger:string;started_at:number|null};
/** Owner-only, read-only view. A persisted 'running' row alone is not proof of an executing agent. */
export function activeMissionCards(owner:string): {botId:string;mission:CommandMission}[] {
 const candidates=q.all<Candidate>(`SELECT b.id AS board,t.task,t.bot,b.lead,b.title,m.generation,t.queue_id,j.trigger,j.started_at
 FROM ma03_tasks t JOIN ma03_boards b ON b.id=t.board
 JOIN ma03_members m ON m.board=b.id AND m.bot=t.bot
 JOIN bot_queue j ON j.id=t.queue_id AND j.bot_id=t.bot
 WHERE b.owner=? AND b.closed IS NULL AND t.state='queued' AND j.status='running'
 ORDER BY j.started_at DESC,t.task LIMIT 2400`,owner);
 const authorized=new Map<string,boolean>();
 const out:{botId:string;mission:CommandMission}[]=[];
 for(const item of candidates){
  const bot=bots.byId(item.bot);
  if(!bot||bot.userId!==owner||bot.generation!==item.generation||bot.hidden||bot.parentId||bot.kind!=="agent")continue;
  let trigger:unknown;try{trigger=JSON.parse(item.trigger);}catch{continue;}
  if(!trigger||typeof trigger!=="object")continue;
  const t=trigger as {kind?:string;thread?:number;missionTask?:{board:string;task:string;generation:number}};
  const thread=t.thread??0;
  if(t.kind!=="bot"||t.missionTask?.board!==item.board||t.missionTask.task!==item.task||t.missionTask.generation!==item.generation||!Number.isSafeInteger(thread)||thread<0||!ownsRunningQueue(bot.id,thread,item.queue_id))continue;
  const live=getLive(bot.id);
  const lane=live.tasks?.find(l=>l.thread===thread)??((live.thread??0)===thread?live:null);
  if(!lane?.running||lane.awaiting)continue;
  if(!authorized.has(item.board)){
   try{authorized.set(item.board,boards.ownerRead(owner,item.board).agentAccess);}catch{authorized.set(item.board,false);}
  }
  if(!authorized.get(item.board))continue;
  const row=thread?rows.get(bot.id,bot.generation,thread):null;
  const link:CommandMission["link"]=row?.body.kind==="message"&&row.body.origin?.kind==="bot"&&row.body.origin.id===item.lead&&!row.thread
   ?{kind:"row",botId:bot.id,seq:row.seq}:{kind:"bot",botId:bot.id};
  out.push({botId:bot.id,mission:{kind:"task",title:item.title,since:lane.startedAt??item.started_at??0,link}});
 }
 return out;
}
