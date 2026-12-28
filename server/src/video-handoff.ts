import type { ToolContext } from "./agent/tools.js";
import { bots,pages,rows } from "./store.js";
import { config } from "./config.js";
import { pageFiles,pageVersions } from "./pagefiles.js";
import { projectHandoffCard } from "./clientshared/projecthandoff.js";

/** Only after a successful chat edit. The original video project and page token are reused, never copied. */
export function offerVideoHandoff(c:ToolContext,name:string):boolean{
 try{
  const current=bots.byId(c.bot.id);
  if(c.signal.aborted||!current||current.userId!==c.user.id||current.generation!==c.bot.generation)return false;
  if(!/^artifact-video-[a-f0-9-]{36}$/.test(name))return false;
  const path="artifacts/"+name+".html",page=pages.forPath(current.id,path,config.publicUrl),head=pageVersions.list(current.id,path)[0];
  if(!page||page.userId!==c.user.id||page.visibility!=="private"||!head||typeof pageFiles.get(current.id,path,"studio.json")!=="string")return false;
  const card=projectHandoffCard({studio:"video",ownerId:c.user.id,projectId:page.token,version:{kind:"revision",value:head.id}});
  if(!card)return false;
  rows.append(c.bot,{kind:"card",card},c.thread);
  return true;
 }catch{return false;}
}
