import { connectors } from "./connectors.js";
import { bots } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { localTools } from "./localtools.js";
import { apiConnectors } from "./apiconnectors.js";
import { nativeToolsFor } from "./native/tools.js";
import { capabilityProjection, type CapabilitySource } from "./universal-capabilities.js";
import { httpReadSchema } from "./universal-read-binding.js";
import { social } from "./social-service.js";
import { socialIdentities, socialIdentitySources } from "./social-account-capability.js";
import { socialRemoteNetworkAllowed } from "./social-local-policy.js";

/** Only called after authenticating the owner and checking the selected agent.
 * No MCP discovery, HTTP fetch, provider call, or subprocess start on this read path.
 */
export function universalCapabilitySources(ownerId:string,botId:string){
  const bot=bots.owned(ownerId,botId);
  if(!bot||bot.kind!=="agent"||bot.hidden||bot.parentId||bot.listHidden||isPrivateBot(botId))throw Error("Agent unavailable.");
  const sources:CapabilitySource[]=[];
  for(const [adapter,connections] of [["mcp-remote",connectors.capabilitySnapshot(ownerId,botId)],["mcp-local",localTools.capabilitySnapshot(botId)]] as const){
    for(const c of connections)for(const t of c.tools)sources.push({adapter,connectionId:c.id,connectionName:c.name,connectionState:c.status,operation:t.name,schema:t.schema,
      effect:t.destructive?"destructive-declared":t.readOnly?"read-declared":"unknown"});
  }
  for(const c of apiConnectors.list(ownerId))for(const e of c.endpoints)sources.push({adapter:"http",connectionId:c.id,connectionName:c.name,connectionState:c.status==="active"?"approved-not-tested":"pending",
    operation:e.method+" "+e.path,schema:e.method==="GET"?httpReadSchema(c,e.path):undefined,effect:e.method==="GET"?"read-declared":e.method==="DELETE"?"destructive-declared":"write-declared"});
  for(const t of nativeToolsFor(ownerId))sources.push({adapter:"native",connectionId:t.accountId,connectionName:t.accountName,connectionState:"configured",operation:t.action,schema:t.spec.inputSchema,
    effect:t.risk==="read"?"read-declared":t.risk==="write"?"write-declared":"unknown"});
  sources.push(...socialIdentitySources(socialIdentities(social.accounts.list(ownerId),socialRemoteNetworkAllowed)));
  return sources;
}
export function universalCapabilities(ownerId:string,botId:string){
  const sources=universalCapabilitySources(ownerId,botId);
  return {observedAt:Date.now(),executionAuthorized:false as const,operations:capabilityProjection(sources),truncated:sources.length>1000};
}
