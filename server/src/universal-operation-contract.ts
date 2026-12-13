import { capabilityProjection, type CapabilitySource } from "./universal-capabilities.js";
import { boundedJson, type Json } from "./workflow-data.js";

type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==="object"&&!Array.isArray(x);
const own=(x:object,k:string)=>Object.prototype.hasOwnProperty.call(x,k);
const forbidden=new Set(["__proto__","prototype","constructor"]);
type Field={name:string;type:string;required:boolean};
const allowed=new Set(["type","properties","required","additionalProperties","items","enum","description","title","default","examples","$schema","minimum","maximum","minLength","maxLength","minItems","maxItems"]);
function fail():never{throw Error("Unsupported or invalid operation contract.");}
function compile(raw:unknown,depth=0,budget={left:300}):(value:Json)=>boolean{
 if(depth>12||--budget.left<0||!obj(raw)||Object.keys(raw).some(k=>!allowed.has(k)))return fail();
 const type=raw.type;
 if(!["object","array","string","number","integer","boolean","null"].includes(String(type)))return fail();
 const limits=["minimum","maximum","minLength","maxLength","minItems","maxItems"] as const;
 for(const k of limits)if(own(raw,k)){
  const v=raw[k];const numeric=k==="minimum"||k==="maximum";
  if(typeof v!=="number"||!Number.isFinite(v)||(!numeric&&(!Number.isSafeInteger(v)||v<0)))return fail();
  if(numeric?type!=="number"&&type!=="integer":k.endsWith("Length")?type!=="string":type!=="array")return fail();
 }
 if(type!=="object"&&["properties","required","additionalProperties"].some(k=>own(raw,k)))return fail();
 if(type!=="array"&&own(raw,"items"))return fail();
 let checks=new Map<string,(v:Json)=>boolean>(),required:string[]=[];
 if(type==="object"){
  if(raw.properties!==undefined&&!obj(raw.properties))return fail();
  for(const [k,v] of Object.entries(raw.properties??{})){
   if(!k||k.length>120||forbidden.has(k))return fail();
   checks.set(k,compile(v,depth+1,budget));
  }
  if(raw.required!==undefined){
   if(!Array.isArray(raw.required)||raw.required.some(k=>typeof k!=="string"||!checks.has(k)))return fail();
   required=raw.required;
  }
  if(raw.additionalProperties!==undefined&&typeof raw.additionalProperties!=="boolean")return fail();
 }
 const item=type==="array"?compile(raw.items,depth+1,budget):null;
 if(raw.enum!==undefined&&(!Array.isArray(raw.enum)||raw.enum.length>100||raw.enum.some(v=>v!==null&&!["string","number","boolean"].includes(typeof v))))return fail();
 const within=(v:number,min:unknown,max:unknown)=>(typeof min!=="number"||v>=min)&&(typeof max!=="number"||v<=max);
 return (v:Json)=>{
  if(Array.isArray(raw.enum)&&!raw.enum.some(e=>e===v))return false;
  switch(type){
   case "object":return obj(v)&&required.every(k=>own(v,k))&&Object.entries(v).every(([k,x])=>checks.has(k)?checks.get(k)!(x as Json):false);
   case "array":return Array.isArray(v)&&within(v.length,raw.minItems,raw.maxItems)&&v.every(item!);
   case "string":return typeof v==="string"&&within([...v].length,raw.minLength,raw.maxLength);
   case "integer":return typeof v==="number"&&Number.isSafeInteger(v)&&within(v,raw.minimum,raw.maximum);
   case "number":return typeof v==="number"&&within(v,raw.minimum,raw.maximum);
   case "boolean":return typeof v==="boolean";
   case "null":return v===null;
   default:return false;
  }
 };
}
function resolve(sources:CapabilitySource[],id:string){
 const matches=sources.filter(s=>capabilityProjection([s])[0]?.id===id);
 if(matches.length!==1)throw Error("Operation unavailable or ambiguous.");
 const source=matches[0]!,capability=capabilityProjection([source])[0]!;
 if(!capability.schemaHash||!obj(source.schema)||source.schema.type!=="object")throw Error("Operation schema unavailable.");
 const check=compile(source.schema);
 return {source,capability,check};
}
/** Metadata for a simple form; never returns provider defaults, descriptions, or secret values. */
export function describeOperation(sources:CapabilitySource[],id:string){
 const {source,capability}=resolve(sources,id);
 const schema=source.schema as Obj;
 const required=Array.isArray(schema.required)?schema.required:[];
 const fields:Field[]=Object.entries(schema.properties??{}).map(([name,value])=>({name,type:String((value as Obj).type),required:required.includes(name)}));
 return {capability,fields,executionAuthorized:false as const};
}
/** Validate exact operation and schema revision. No authorization grant and no external effect. */
export function preflightOperation(sources:CapabilitySource[],id:string,expectedSchemaHash:string,args:unknown){
 const {capability,check}=resolve(sources,id);
 if(capability.schemaHash!==expectedSchemaHash)throw Error("Operation contract changed.");
 if(!["connected","configured"].includes(capability.connectionState)&&!(capability.adapter==="http"&&capability.connectionState==="approved-not-tested"))throw Error("Operation connection unavailable.");
 const input=boundedJson(args);
 if(!check(input))throw Error("Operation arguments rejected.");
 return {capabilityId:id,schemaHash:expectedSchemaHash,valid:true as const,executionAuthorized:false as const};
}
