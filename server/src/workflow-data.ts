/** Bounded JSON data operations. No eval, filesystem, network or model calls. */
export type Json = null|boolean|number|string|Json[]|{[k:string]:Json};
type Scalar = null|boolean|number|string;
const forbidden=new Set(["__proto__","prototype","constructor"]);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function bad():never{throw Error("Invalid or unsupported workflow data operation.");}
export function boundedJson(value:unknown):Json{
 let count=0,bytes=0;
 function visit(v:unknown,depth:number):Json{
  if(++count>10000||depth>24)bad();
  if(v===null||typeof v==="boolean")return v;
  if(typeof v==="number"){if(!Number.isFinite(v))bad();return v;}
  if(typeof v==="string"){bytes+=Buffer.byteLength(v);if(bytes>256000)bad();return v;}
  if(Array.isArray(v))return v.map(x=>visit(x,depth+1));
  if(!plain(v))return bad();
  const out:Record<string,Json>=Object.create(null);
  for(const [k,x] of Object.entries(v)){bytes+=Buffer.byteLength(k);if(forbidden.has(k)||bytes>256000)bad();out[k]=visit(x,depth+1);}
  return out;
 }
 const result=visit(value,0);
 if(Buffer.byteLength(JSON.stringify(result))>256000)bad();
 return result;
}
function pointer(path:unknown):string[]{
 if(typeof path!=="string"||path.length>500||(path!==""&&!path.startsWith("/")))bad();
 const p=path===""?[]:path.slice(1).split("/").map(s=>{if(/~(?![01])/.test(s))bad();return s.replace(/~1/g,"/").replace(/~0/g,"~");});
 if(p.length>24||p.some(s=>forbidden.has(s)))bad();return p;
}
function lookup(v:Json,path:string[]):{found:boolean;value:Json}{
 for(const key of path){
  if(v===null||typeof v!=="object"||!own(v,key)||(Array.isArray(v)&&!(/^(0|[1-9][0-9]*)$/.test(key))))return {found:false,value:null};
  v=(v as Record<string,Json>)[key]!;
 }
 return {found:true,value:v};
}
const scalar=(v:unknown):v is Scalar=>v===null||typeof v==="string"||typeof v==="boolean"||(typeof v==="number"&&Number.isFinite(v));
function predicate(raw:unknown):(item:Json)=>boolean{
 if(!plain(raw))return bad();
 const path=pointer(raw.path),op=raw.op;
 if(op==="exists")return item=>lookup(item,path).found;
 if(!["eq","ne","gt","gte","lt","lte"].includes(String(op))||!scalar(raw.value))return bad();
 const expected=raw.value;
 return item=>{
  const got=lookup(item,path);if(!got.found||!scalar(got.value))return false;
  const v=got.value;
  if(op==="eq")return v===expected;
  if(op==="ne")return v!==expected;
  if(typeof v!=="number"||typeof expected!=="number")return false;
  return op==="gt"?v>expected:op==="gte"?v>=expected:op==="lt"?v<expected:v<=expected;
 };
}
export function evaluateWorkflowData(input:unknown,operation:unknown):Json{
 const data=boundedJson(input);
 if(!plain(operation))return bad();
 if(operation.kind==="select"){
  const got=lookup(data,pointer(operation.path));if(!got.found)return bad();return got.value;
 }
 if(operation.kind==="condition")return predicate(operation.test)(data);
 if(operation.kind==="filter"){
  if(!Array.isArray(data)||data.length>1000)return bad();
  return data.filter(predicate(operation.test));
 }
 if(operation.kind==="map"){
  if(!Array.isArray(data)||data.length>1000||!plain(operation.fields))return bad();
  const fields=Object.entries(operation.fields);
  if(!fields.length||fields.length>40||fields.some(([k])=>!k||k.length>80||forbidden.has(k)))return bad();
  const mappings=fields.map(([k,v])=>[k,pointer(v)] as const);
  return boundedJson(data.map(item=>{
   const out:Record<string,Json>=Object.create(null);
   for(const [k,path] of mappings){const got=lookup(item,path);if(!got.found)bad();out[k]=got.value;}
   return out;
  }));
 }
 if(operation.kind==="merge"){
  if(!Array.isArray(data)||data.length>100||data.some(v=>!Array.isArray(v)))return bad();
  return boundedJson(data.flat());
 }
 return bad();
}
