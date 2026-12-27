import type { ToolContext } from "./agent/tools.js";
import { bots, rows } from "./store.js";
import { botReadDesign } from "./graphicdocs.js";
import { projectHandoffCard } from "./clientshared/projecthandoff.js";

/** Only after a successful create/edit; a card never replays, restores or rolls back the saved revision. */
export function offerDesignHandoff(c:ToolContext,saved:{id:string;version:number}):boolean{
 try {
  const b=bots.byId(c.bot.id);
  if(c.signal.aborted||!b||b.userId!==c.user.id||c.bot.userId!==c.user.id||b.generation!==c.bot.generation)return false;
  const current=botReadDesign(c.user.id,b.id,saved.id);
  if(current.id!==saved.id||current.version!==saved.version||current.kind!=="design")return false;
  const card=projectHandoffCard({studio:"design",ownerId:c.user.id,projectId:saved.id,version:{kind:"revision",value:saved.version}});
  if(!card)return false;
  rows.append(c.bot,{kind:"card",card},c.thread);return true;
 }catch{return false;}
}
