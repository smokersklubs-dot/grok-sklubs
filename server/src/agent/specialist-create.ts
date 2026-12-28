import { q } from "../db.js";
import { config } from "../config.js";
import { bots, type BotRecord } from "../store.js";
import { connectorAllowedFor } from "../connectorbots.js";
import { childBotAutonomy } from "../botdefaults.js";
import { TOOL_GROUPS, type Bot, type ToolGroup } from "../shared.js";
import type { SpecialistAccessSnapshot } from "../recruittypes.js";
import { effectiveDisabledGroups } from "./permission-presets.js";

const groups=(bot:BotRecord):string[]=>effectiveDisabledGroups({disabledTools:bot.disabledTools,permissionPreset:bot.character.permissionPreset});
const ownerConnectors=(userId:string)=>q.all<{id:string}>("SELECT id FROM connectors WHERE user_id=? ORDER BY id",userId).map(r=>r.id);
function activeMaker(maker:BotRecord,userId:string):BotRecord|null {
 const live=bots.owned(userId,maker.id);
 return live&&live.kind==="agent"&&!live.hidden&&!live.parentId&&live.generation===maker.generation&&maker.userId===userId&&!groups(live).includes("team")?live:null;
}
/** Server-captured access ceiling; only ids and tool-family names, never connector credentials. */
export function captureSpecialistAccess(maker:BotRecord,userId:string):SpecialistAccessSnapshot|null {
 const live=activeMaker(maker,userId);if(!live)return null;
 const disabledGroups=[...new Set([...groups(maker),...groups(live)])].sort();
 return {makerId:live.id,generation:live.generation,disabledGroups,allowedConnectorIds:disabledGroups.includes("apps")?[]:ownerConnectors(userId).filter(id=>connectorAllowedFor(id,live.id)),autonomy:childBotAutonomy(live)==="careful"||childBotAutonomy(maker)==="careful"?"careful":"balanced"};
}
const validSnapshot=(s:unknown,maker:BotRecord):s is SpecialistAccessSnapshot=>{
 const p=s as SpecialistAccessSnapshot|null;
 return !!p&&p.makerId===maker.id&&p.generation===maker.generation&&(p.autonomy==="careful"||p.autonomy==="balanced")&&Array.isArray(p.disabledGroups)&&p.disabledGroups.every(g=>(TOOL_GROUPS as readonly string[]).includes(g))&&Array.isArray(p.allowedConnectorIds)&&p.allowedConnectorIds.every(id=>typeof id==="string");
};
/** Both agent-created entry points share this transaction: the bot and its restrictions become visible together.
 * An approved specialist is a separate bot, not a way to regain a maker's disabled families or excluded apps.
 * Positive per-connector choices are never cloned; only the owner's existing defaults or explicit later choices may grant access.
 */
export function createGovernedSpecialist(maker:BotRecord,userId:string,input:Partial<Bot>,snapshot:unknown=undefined,tainted=false):BotRecord {
 return q.tx(()=>{
  const live=activeMaker(maker,userId);
  const current=captureSpecialistAccess(maker,userId);
  if(!live||!current)throw new Error("The creating agent no longer has permission to create a specialist.");
  if(snapshot!==undefined&&!validSnapshot(snapshot,maker))throw new Error("The specialist authorization is stale. Ask the owner again.");
  const prior=snapshot===undefined?current:snapshot as SpecialistAccessSnapshot;
  if(prior.disabledGroups.includes("team"))throw new Error("The creating agent had no team permission at proposal time.");
  if(!input.name||bots.byName(userId,input.name))throw new Error("The specialist name is missing or already exists.");
  if(bots.createdByBotsSince(userId,Date.now()-86_400_000)>=config.botCreatePerDay)throw new Error("The daily limit for specialist creation has been reached.");
  const disabledTools=[...new Set([...prior.disabledGroups,...current.disabledGroups])].filter((g):g is ToolGroup=>(TOOL_GROUPS as readonly string[]).includes(g));
  const autonomy=tainted||prior.autonomy==="careful"||current.autonomy==="careful"?"careful":"balanced";
  const child=bots.create(userId,{name:input.name,label:input.label,instructions:input.instructions,model:input.model,shape:input.shape,color:input.color,character:input.character,createdBy:live.id,autonomy});
  bots.patch(child.id,{disabledTools,relayEnabled:false});
  const allowed=new Set(current.allowedConnectorIds.filter(id=>prior.allowedConnectorIds.includes(id)));
  for(const id of ownerConnectors(userId))if(!allowed.has(id)&&connectorAllowedFor(id,child.id)){
    // Existing all-bots default would otherwise broaden the child's access. Do not copy any positive allowlist row.
    q.run("INSERT INTO connector_bot_choice(connector_id,bot_id,allowed) VALUES(?,?,0) ON CONFLICT(connector_id,bot_id) DO UPDATE SET allowed=0",id,child.id);
  }
  return bots.byId(child.id)!;
 });
}
