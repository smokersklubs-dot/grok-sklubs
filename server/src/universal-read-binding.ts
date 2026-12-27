import { schemaFingerprint,capabilityProjection,type CapabilitySource } from "./universal-capabilities.js";
import { preflightOperation } from "./universal-operation-contract.js";
import { boundedJson } from "./workflow-data.js";
import { templateParameters,expandReadPath } from "./universal-http-path.js";
import { SOCIAL_ACCOUNT_STATUS,SOCIAL_STATUS_TOOL_SCHEMA } from "./social-account-capability.js";

type HttpConnection={id:string;name:string;baseUrl:string;host:string;secret:string;status:string;endpoints:{method:string;path:string}[]};
/** First HTTP subset: exact declared static GET paths, no query, template expansion, headers or body. */
export function staticReadPath(path:string){
 return /^\/[A-Za-z0-9_./-]{0,199}$/.test(path)&&!path.includes("..")&&!path.includes("//")&&!path.split("/").includes(".");
}
export function httpReadSchema(connection:HttpConnection,path:string){
 const names=templateParameters(path);
 if(connection.status!=="active"||!names||!connection.endpoints.some(e=>e.method==="GET"&&e.path===path))return undefined;
 const description="binding:"+schemaFingerprint([connection.id,connection.name,connection.baseUrl,connection.host,connection.secret,path]);
 if(!names.length)return {type:"object",properties:{},additionalProperties:false,description};
 return {type:"object",properties:Object.fromEntries(names.map(name=>[name,{type:"string",minLength:1,maxLength:120}])),required:names,additionalProperties:false,description};
}
type Remote={connectorId:string;remoteName:string;readOnly:boolean;destructive?:boolean;command?:boolean;native?:{accountId:string;risk:string}};
type TurnInventory={builtin:Map<string,unknown>;remote:Map<string,Remote>;tools:{name:string;inputSchema:unknown}[]};
export type ReadBinding={name:string;input:Record<string,unknown>;capabilityId:string;schemaHash:string};
export function bindUniversalRead(sources:CapabilitySource[],id:string,hash:string,args:unknown,inventory:TurnInventory):ReadBinding{
 preflightOperation(sources,id,hash,args);
 const found=sources.filter(s=>capabilityProjection([s])[0]?.id===id);
 if(found.length!==1)throw Error("Unavailable operation.");
 const s=found[0]!;
 if(s.effect!=="read-declared")throw Error("Operation not a declared read.");
 const input=boundedJson(args);
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Invalid arguments.");
 if(s.adapter==="http"){
  const template=s.operation.startsWith("GET ")?s.operation.slice(4):"";
  if(!inventory.builtin.has("api_get"))throw Error("HTTP binding unavailable.");
  const path=expandReadPath(template,input);
  const parameters=Object.keys(input).length?{endpoint_template:template,path_params:input}:{};
  return {name:"api_get",input:{connector:s.connectionName,connector_id:s.connectionId,endpoint_hash:hash,path,...parameters},capabilityId:id,schemaHash:hash};
 }
 if(s.adapter==="social"){
  if(s.operation!==SOCIAL_ACCOUNT_STATUS||Object.keys(input).length!==0||!inventory.builtin.has(SOCIAL_ACCOUNT_STATUS))throw Error("Social identity read unavailable.");
  const specs=inventory.tools.filter(t=>t.name===SOCIAL_ACCOUNT_STATUS);
  if(specs.length!==1||schemaFingerprint(specs[0]!.inputSchema)!==schemaFingerprint(SOCIAL_STATUS_TOOL_SCHEMA))throw Error("Social status tool schema changed.");
  return {name:SOCIAL_ACCOUNT_STATUS,input:{account_id:s.connectionId},capabilityId:id,schemaHash:hash};
 }
 // Local stdio tools remain excluded from automatic dispatch until isolation and CM07 are qualified.
 if(s.adapter!=="mcp-remote"&&s.adapter!=="native")throw Error("Adapter not qualified for deterministic reads.");
 const matches=[...inventory.remote.entries()].filter(([name,r])=>!inventory.builtin.has(name)&&r.readOnly&&!r.destructive&&!r.command&&r.remoteName===s.operation&&
   (s.adapter==="native"?r.native?.accountId===s.connectionId&&r.native.risk==="read":!r.native&&r.connectorId===s.connectionId));
 if(matches.length!==1)throw Error("Operation is not uniquely available in this native turn.");
 const name=matches[0]![0];
 const specs=inventory.tools.filter(t=>t.name===name);
 if(specs.length!==1||schemaFingerprint(specs[0]!.inputSchema)!==hash)throw Error("Native tool schema changed.");
 return {name,input:input as Record<string,unknown>,capabilityId:id,schemaHash:hash};
}
