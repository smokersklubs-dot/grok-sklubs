export type ConnectorField={name:string;type:string;required:boolean};
export type ConnectorIdentity={id:string;connectionId:string;connectionState:string;adapter:string;operation:string;schemaHash:string|null;effect:string;executionAuthorized:false};
export type VerifiedConnector={scope:string;args:string};
const forbidden=new Set(["__proto__","prototype","constructor"]);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
export function parseConnectorArgs(text:string):Record<string,unknown>{
 if(text.length>32000)throw Error("args");
 const parsed:unknown=JSON.parse(text);
 if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||Object.keys(parsed).some(k=>forbidden.has(k)))throw Error("args");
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
 Object.defineProperty(args,field.name,{value,writable:true,enumerable:true,configurable:true});
 const result=JSON.stringify(args,null,2);if(result.length>32000)throw Error("args");return result;
}
export function connectorScope(accountId:string,agentId:string,cap:ConnectorIdentity|undefined):string{
 return cap&&typeof cap.connectionId==="string"&&cap.connectionId?JSON.stringify([accountId,agentId,cap.id,cap.connectionId,cap.adapter,cap.operation,cap.connectionState,cap.schemaHash,cap.effect]):"";
}
export function canBindConnector(cap:ConnectorIdentity|undefined):boolean{
 return !!cap?.schemaHash&&typeof cap.connectionId==="string"&&!!cap.connectionId&&cap.executionAuthorized===false&&cap.effect==="read-declared"&&(["connected","configured"].includes(cap.connectionState)||cap.adapter==="http"&&cap.connectionState==="approved-not-tested");
}
export function matchesConnectorContract(accountId:string,agentId:string,current:ConnectorIdentity,described:ConnectorIdentity):boolean{
 return described.executionAuthorized===false&&connectorScope(accountId,agentId,current)===connectorScope(accountId,agentId,described);
}
export function currentConnectorVerification(verified:VerifiedConnector|null,scope:string,args:string):boolean{
 try{return !!scope&&!!verified&&verified.scope===scope&&verified.args===normalizedConnectorArgs(args);}catch{return false;}
}
