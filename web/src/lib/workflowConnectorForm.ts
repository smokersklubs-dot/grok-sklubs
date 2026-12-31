export type ConnectorField={name:string;type:string;required:boolean};
export type ConnectorIdentity={id:string;connectionId:string;connectionState:string;adapter:string;operation:string;schemaHash:string|null;effect:string;executionAuthorized:false};
export type VerifiedConnector={scope:string;args:string};
const forbidden=new Set(["__proto__","prototype","constructor"]);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
function safeConnectorJson(value:unknown,depth=0,budget={left:10000}):boolean{
 if(depth>24||--budget.left<0)return false;
 if(value===null||typeof value==="string"||typeof value==="boolean")return true;
 if(typeof value==="number")return Number.isFinite(value);
 if(Array.isArray(value))return value.every(v=>safeConnectorJson(v,depth+1,budget));
 if(!value||typeof value!=="object")return false;
 return Object.entries(value).every(([k,v])=>!forbidden.has(k)&&safeConnectorJson(v,depth+1,budget));
}
export function parseConnectorArgs(text:string):Record<string,unknown>{
 if(text.length>32000)throw Error("args");
 const parsed:unknown=JSON.parse(text);
 if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||!safeConnectorJson(parsed))throw Error("args");
 return parsed as Record<string,unknown>;
}
export function normalizedConnectorArgs(text:string):string{return JSON.stringify(parseConnectorArgs(text));}
export function validConnectorFields(value:unknown):value is ConnectorField[]{
 return Array.isArray(value)&&value.length<=300&&value.every(f=>f&&typeof f==="object"&&!Array.isArray(f)&&typeof f.name==="string"&&f.name.length>0&&f.name.length<=120&&!forbidden.has(f.name)&&["string","number","integer","boolean","array","object","null"].includes(f.type)&&typeof f.required==="boolean")&&new Set(value.map(f=>f.name)).size===value.length;
}
export function connectorFieldValue(text:string,field:ConnectorField):string{
 try{
  const args=parseConnectorArgs(text);if(!own(args,field.name))return "";
  const value=args[field.name];return typeof value==="string"?value:JSON.stringify(value)??"";
 }catch{return "";}
}
/** Convert explicitly entered form values. Never infer defaults or execute expressions. */
export function editConnectorField(text:string,field:ConnectorField,raw:string):string{
 if(!validConnectorFields([field]))throw Error("field");
 const args=parseConnectorArgs(text);
 if(raw===""&&!field.required){delete args[field.name];return JSON.stringify(args,null,2);}
 let value:unknown;
 if(field.type==="string")value=raw;
 else if(field.type==="boolean"){if(raw!=="true"&&raw!=="false")throw Error("field");value=raw==="true";}
 else if(field.type==="number"||field.type==="integer"){
  if(raw.trim()==="")throw Error("field");const numeric=Number(raw);
  if(!Number.isFinite(numeric)||field.type==="integer"&&!Number.isSafeInteger(numeric))throw Error("field");value=numeric;
 }else{
  value=JSON.parse(raw);
  if(field.type==="array"&&!Array.isArray(value)||field.type==="object"&&(!value||typeof value!=="object"||Array.isArray(value))||field.type==="null"&&value!==null)throw Error("field");
 }
 if(!safeConnectorJson(value))throw Error("field");
 Object.defineProperty(args,field.name,{value,writable:true,enumerable:true,configurable:true});
 const result=JSON.stringify(args,null,2);if(result.length>32000)throw Error("args");return result;
}
export function connectorScope(accountId:string,agentId:string,cap:ConnectorIdentity|undefined):string{
 return cap&&typeof cap.connectionId==="string"&&cap.connectionId?JSON.stringify([accountId,agentId,cap.id,cap.connectionId,cap.adapter,cap.operation,cap.connectionState,cap.schemaHash,cap.effect]):"";
}
export function canBindConnector(cap:ConnectorIdentity|undefined):boolean{
 return !!cap?.schemaHash&&["native","mcp-remote","mcp-local","http"].includes(cap.adapter)&&typeof cap.connectionId==="string"&&!!cap.connectionId&&cap.executionAuthorized===false&&cap.effect==="read-declared"&&(["connected","configured"].includes(cap.connectionState)||cap.adapter==="http"&&cap.connectionState==="approved-not-tested");
}
export function matchesConnectorContract(accountId:string,agentId:string,current:ConnectorIdentity,described:ConnectorIdentity):boolean{
 return described.executionAuthorized===false&&connectorScope(accountId,agentId,current)===connectorScope(accountId,agentId,described);
}
export function currentConnectorVerification(verified:VerifiedConnector|null,scope:string,args:string):boolean{
 try{return !!scope&&!!verified&&verified.scope===scope&&verified.args===normalizedConnectorArgs(args);}catch{return false;}
}

export type ConnectorWritePilot={kind:"connector_write";state:"pilot-unverified"|"not-enabled";requiresApproval:true;executionAuthorized:false;fields:ConnectorField[];restriction:"sheets-literal-row-append-only"|"gmail-user-label-add-only"};
export type ConnectorCapability=ConnectorIdentity&{connectionName:string;workflowWrite?:ConnectorWritePilot};
export type ConnectorCatalogue={operations:ConnectorCapability[];executionAuthorized:false;truncated:boolean};
export type ConnectorAccess="read"|"pilot-write"|"disabled-write"|"unavailable";
export type ConnectorFilter="all"|"reads"|"unavailable";
const adapters=new Set(["native","mcp-remote","mcp-local","http"]);
const effects=new Set(["read-declared","write-declared","destructive-declared","unknown"]);
const str=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
export function validConnectorCatalogue(value:unknown):value is ConnectorCatalogue{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const c=value as Record<string,unknown>,ops=c.operations;
 if(c.executionAuthorized!==false||typeof c.truncated!=="boolean"||!Array.isArray(ops)||ops.length>1000)return false;
 if(!ops.every(x=>{
  if(!x||typeof x!=="object"||Array.isArray(x))return false;
  return str(x.id,128)&&str(x.connectionId,128)&&str(x.connectionName,120)&&str(x.operation,300)&&str(x.connectionState,120)&&adapters.has(x.adapter)&&effects.has(x.effect)&&(x.schemaHash===null||str(x.schemaHash,128))&&x.executionAuthorized===false;
 }))return false;
 return new Set(ops.map(x=>x.id)).size===ops.length;
}
/** Provider claims and connected status are not grants. Pilot writes are informational only. */
export function connectorAccess(cap:ConnectorCapability|undefined):ConnectorAccess{
 if(canBindConnector(cap))return "read";
 if(!cap||cap.executionAuthorized!==false||cap.adapter!=="native"||cap.effect!=="write-declared"||cap.connectionState!=="configured"||!cap.schemaHash)return "unavailable";
 const w=cap.workflowWrite;
 const restriction=cap.operation==="sheet_append"?"sheets-literal-row-append-only":cap.operation==="mail_label"?"gmail-user-label-add-only":null;
 if(!restriction||!w||w.kind!=="connector_write"||w.executionAuthorized!==false||w.requiresApproval!==true||w.restriction!==restriction||!validConnectorFields(w.fields))return "unavailable";
 const declared=w.fields.map(f=>[f.name,f.type,f.required]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 const expected=restriction==="gmail-user-label-add-only"?[["add","array",true],["id","string",true]]:[["range","string",true],["spreadsheet_id","string",true],["values","array",true]];
 if(JSON.stringify(declared)!==JSON.stringify(expected))return "unavailable";
 return w.state==="pilot-unverified"?"pilot-write":w.state==="not-enabled"?"disabled-write":"unavailable";
}
export const connectorConnectionKey=(cap:ConnectorIdentity)=>JSON.stringify([cap.adapter,cap.connectionId]);
const normalized=(value:string)=>value.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase().trim();
export function filterConnectorCapabilities(operations:ConnectorCapability[],query:string,filter:ConnectorFilter,connection:string){
 const terms=normalized(query).split(/\s+/).filter(Boolean);
 return operations.filter(cap=>{
  if(connection!=="all"&&connectorConnectionKey(cap)!==connection)return false;
  if(filter==="reads"&&connectorAccess(cap)!=="read"||filter==="unavailable"&&connectorAccess(cap)==="read")return false;
  const hay=normalized([cap.connectionName,cap.operation,cap.adapter,cap.connectionState,cap.effect].join(" "));
  return terms.every(t=>hay.includes(t));
 });
}
export function groupConnectorCapabilities(operations:ConnectorCapability[]){
 const groups=new Map<string,{key:string;name:string;adapter:string;operations:ConnectorCapability[]}>();
 for(const cap of operations){
  const key=connectorConnectionKey(cap);
  const old=groups.get(key);
  if(old)old.operations.push(cap);else groups.set(key,{key,name:cap.connectionName,adapter:cap.adapter,operations:[cap]});
 }
 return [...groups.values()];
}
export type ConnectorArgumentIssues={invalidJson:boolean;missing:string[];unknown:string[];invalid:string[]};
function matchesFieldValue(value:unknown,type:string){
 if(type==="null")return value===null;
 if(type==="array")return Array.isArray(value);
 if(type==="object")return !!value&&typeof value==="object"&&!Array.isArray(value);
 if(type==="integer")return typeof value==="number"&&Number.isSafeInteger(value);
 if(type==="number")return typeof value==="number"&&Number.isFinite(value);
 return typeof value===type;
}
/** Early, local shape check only. Server preflight remains authoritative for nested schemas, enums and limits. */
export function connectorArgumentIssues(text:string,fields:ConnectorField[]):ConnectorArgumentIssues{
 const empty={invalidJson:false,missing:[],unknown:[],invalid:[]};
 if(!validConnectorFields(fields))return {...empty,invalidJson:true};
 try{
  const args=parseConnectorArgs(text),names=new Set(fields.map(f=>f.name));
  return {invalidJson:false,missing:fields.filter(f=>f.required&&!own(args,f.name)).map(f=>f.name),unknown:Object.keys(args).filter(k=>!names.has(k)),invalid:fields.filter(f=>own(args,f.name)&&!matchesFieldValue(args[f.name],f.type)).map(f=>f.name)};
 }catch{return {...empty,invalidJson:true};}
}
