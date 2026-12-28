import { appsAllowed } from "./agent/permission-presets.js";
import { sheetsWriteGranted } from "./native/sheets.js";
import { q } from "./db.js";
import { bots, users } from "./store.js";
import { accounts, nativeWorkflowCredentialFingerprint } from "./native/accounts.js";
import { universalCapabilitySources } from "./universal-capability-source.js";
import { schemaFingerprint } from "./universal-capabilities.js";
import { boundedJson, type Json } from "./workflow-data.js";
import { parseConnectorWriteOp, writeCapability, pinnedConnectorWrite, connectorWriteHash, type ConnectorWritePin, type ConnectorWriteOp, type WriteScope } from "./workflow-native-write-contract.js";
import { pauses } from "./pauses.js";
import { randomUUID } from "node:crypto";
import type { ToolUseBlock } from "./llm/types.js";
export { parseConnectorWriteOp, connectorWriteHash };
const fail=():never=>{throw Error("Écriture de connecteur indisponible ou droits modifiés. Rien n'est envoyé.");};
function identity(ownerId:string,accountId:string){
 const acc=accounts.owned(ownerId,accountId),credentialFingerprint=nativeWorkflowCredentialFingerprint(ownerId,accountId);
 if(!acc||!(acc.app==="gmail"||acc.app==="gsheets"&&sheetsWriteGranted(acc))||acc.status!=="ready"||!acc.identity||!credentialFingerprint)return fail();
 return {accountId,app:acc.app,identity:acc.identity,credentialFingerprint};
}
export function preflightConnectorWrite(ownerId:string,op:ConnectorWriteOp):void{
 if(process.env.WORKFLOW_NATIVE_WRITE_ENABLED!=="1")return fail();
 const bot=bots.owned(ownerId,op.botId);if(!bot||!appsAllowed(bot)||pauses.of(bot))return fail();
 const {capability}=writeCapability(universalCapabilitySources(ownerId,op.botId),op);
 identity(ownerId,capability.connectionId);
}
function stored(scope:WriteScope):ConnectorWriteOp{
 const row=q.get<{revision:number;json:string}>("SELECT revision,json FROM workflow_drafts WHERE owner_id=? AND id=?",scope.ownerId,scope.draftId);
 if(!row||row.revision!==scope.revision)return fail();
 const draft=JSON.parse(row.json);
 const node=draft?.nodes?.find((n:{id:string})=>n.id===scope.nodeId);
 if(!node||node.kind!=="action")return fail();
 return parseConnectorWriteOp(node.config?.operation);
}
export function prepareConnectorWrite(ownerId:string,at:{draftId:string;revision:number;runId:string;nodeId:string},op:ConnectorWriteOp,input:unknown):ConnectorWritePin{
 if(process.env.WORKFLOW_NATIVE_WRITE_ENABLED!=="1")return fail();
 const bot=bots.owned(ownerId,op.botId);if(!bot||!appsAllowed(bot)||pauses.of(bot))return fail();
 const scope:WriteScope={ownerId,draftId:at.draftId,revision:at.revision,runId:at.runId,nodeId:at.nodeId,botId:bot.id,generation:bot.generation};
 if(schemaFingerprint(stored(scope))!==schemaFingerprint(op))return fail();
 const sources=universalCapabilitySources(ownerId,bot.id), {capability}=writeCapability(sources,op);
 return pinnedConnectorWrite(sources,scope,op,identity(ownerId,capability.connectionId),input);
}
function valid(ownerId:string,approvalId:string,pin:ConnectorWritePin):boolean{
 try{
  if(process.env.WORKFLOW_NATIVE_WRITE_ENABLED!=="1"||pin.ownerId!==ownerId)return false;
  const row=q.get<{status:string;action_hash:string;run_id:string;node_id:string;revision:number;draft_id:string;method:string}>("SELECT status,action_hash,run_id,node_id,revision,draft_id,method FROM workflow_write_approvals WHERE owner_id=? AND id=?",ownerId,approvalId);
  if(!row||row.status!=="sending"||row.method!=="CONNECTOR_WRITE"||row.action_hash!==connectorWriteHash(pin)||row.run_id!==pin.runId||row.node_id!==pin.nodeId||row.revision!==pin.revision||row.draft_id!==pin.draftId)return false;
  const bot=bots.owned(ownerId,pin.botId);if(!bot||bot.generation!==pin.generation||!appsAllowed(bot)||pauses.of(bot))return false;
  const op=stored(pin),fresh=pinnedConnectorWrite(universalCapabilitySources(ownerId,pin.botId),{ownerId,draftId:pin.draftId,revision:pin.revision,runId:pin.runId,nodeId:pin.nodeId,botId:pin.botId,generation:pin.generation},op,identity(ownerId,pin.accountId),pin.args);
  return connectorWriteHash(fresh)===connectorWriteHash(pin);
 }catch{return false;}
}
export type NativeWorkflowGuard={pin:ConnectorWritePin;current:()=>boolean;signal:AbortSignal};
/** Only the existing Workflow approval transition to sending can call this dispatcher. Native policy remains authoritative:
 * an ordinary exact native ask is answered by that one card; block or a different/special ask is never bypassed. */
export async function dispatchConnectorWrite(ownerId:string,approvalId:string,pin:ConnectorWritePin):Promise<{status:"done"|"failed"|"uncertain";output?:Json}>{
 if(!valid(ownerId,approvalId,pin))return {status:"failed"};
 const signal=AbortSignal.timeout(60_000),current=()=>!signal.aborted&&valid(ownerId,approvalId,pin);
 let attempted=false;
 try{
  const [{newTurn,judge,runReserved},{authorize},{bindCall},{actionHash},{QUOTE_ARG,QUOTE_SCHEMA}]=await Promise.all([import("./agent/loop.js"),import("./agent/authorize.js"),import("./agent/bind.js"),import("./agent/executions.js"),import("./agent/grounding.js")]);
  const bot=bots.owned(ownerId,pin.botId),user=users.byId(ownerId);
  if(!bot||!user||!current())return {status:"failed"};
  const turn=await newTurn(bot,user,0,signal,false,{kind:"routine",name:"Workflow connector write",text:"",tainted:true});
  turn.tainted=true;turn.scheduledWork=true;
  const matches=[...turn.remote.entries()].filter(([name,r])=>!turn.builtin.has(name)&&!r.command&&!r.destructive&&!r.readOnly&&r.native?.accountId===pin.accountId&&r.native.risk==="write"&&r.remoteName===pin.operation);
  if(matches.length!==1)return {status:"failed"};
  const name=matches[0]![0],specs=turn.tools.filter(x=>x.name===name);
  if(specs.length!==1||!current())return {status:"failed"};
  const schema=structuredClone(specs[0]!.inputSchema);
  if(Object.hasOwn(schema.properties,QUOTE_ARG)){
   if(schemaFingerprint(schema.properties[QUOTE_ARG])!==schemaFingerprint(QUOTE_SCHEMA))return {status:"failed"};
   delete schema.properties[QUOTE_ARG];
  }
  if(schemaFingerprint(schema)!==pin.schemaHash)return {status:"failed"};
  const call:ToolUseBlock={type:"tool_use",id:"wfc_"+randomUUID(),name,input:structuredClone(pin.args)};
  await bindCall(turn,call);
  const hash=actionHash(name,call.input);
  if(schemaFingerprint(call.input)!==schemaFingerprint(pin.args)||!current())return {status:"failed"};
  const base=judge(turn,call),verdict=await authorize(turn,call);
  const sameNativeAsk=base.kind==="ask"&&verdict.kind==="ask"&&base.policyKey===verdict.policyKey&&base.title===verdict.title&&base.reason===verdict.reason&&base.source===verdict.source&&base.fixed===verdict.fixed&&!verdict.note&&!verdict.irreversible&&!verdict.redaction&&!verdict.resend&&!verdict.conversation;
  if((verdict.kind!=="allow"&&!sameNativeAsk)||base.kind==="block"||!current()||actionHash(name,call.input)!==hash)return {status:"failed"};
  // This is the single exact Workflow approval, not a standing policy or a retry grant.
  turn.workflowNativeWrite={pin,current,signal};
  attempted=true;
  const output=await runReserved(turn,call,{by:"approval",reason:"Exact workflow connector approval "+approvalId},"",hash,()=>{});
  if(output.isError||!current()||!output.structured)return {status:"uncertain"};
  return {status:"done",output:boundedJson(output.structured.value)};
 }catch{return {status:attempted?"uncertain":"failed"};}
}
