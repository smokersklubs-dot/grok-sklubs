import { boundedJson } from "./workflow-data.js";
import { schemaFingerprint } from "./universal-capabilities.js";
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==="object"&&!Array.isArray(x);
const methods=["get","post","put","patch","delete"];
type Parameter={name:string;in:"path"|"query";required:boolean;type:"string"|"number"|"integer"|"boolean"};
export type ImportedOperation={method:string;path:string;parameters:Parameter[];jsonBody:boolean;schemaHash:string|null;executionAuthorized:false};
export type ImportResult={operations:ImportedOperation[];unsupported:{method:string;path:string;reason:string}[];executionAuthorized:false};
/** Metadata-only compiler for an explicit subset of OpenAPI 3.x JSON. No URLs fetched,
 * no credential handling, no activation. Unsupported references/serialization are reported.
 */
export function inspectOpenApi(document:unknown):ImportResult{
 const doc=boundedJson(document);
 if(!obj(doc)||typeof doc.openapi!=="string"||!/^3\.[012](?:\.\d+)?$/.test(doc.openapi)||!obj(doc.paths))throw Error("OpenAPI 3.x JSON paths required.");
 if(Object.keys(doc.paths).length>100)throw Error("OpenAPI path limit exceeded.");
 const result:ImportResult={operations:[],unsupported:[],executionAuthorized:false};
 function resolve(value:unknown,section:"parameters"|"requestBodies"|"schemas"):Obj{
  if(!obj(value))throw Error("Invalid definition");
  if(!("$ref" in value))return value;
  const prefix="#/components/"+section+"/";
  if(typeof value.$ref!=="string"||!value.$ref.startsWith(prefix)||Object.keys(value).length!==1)throw Error("Unsupported reference");
  const name=value.$ref.slice(prefix.length);
  if(!/^[a-zA-Z0-9._-]{1,120}$/.test(name)||["__proto__","constructor","prototype"].includes(name))throw Error("Unsupported reference");
  const root=doc as Obj;
  const components=root.components;
  const group=obj(components)?components[section]:null;
  const target=obj(group)&&Object.prototype.hasOwnProperty.call(group,name)?group[name]:null;
  if(!obj(target)||"$ref" in target)throw Error("Chained or missing reference");
  return target;
 }
 function parameter(value:unknown):Parameter{
  const p=resolve(value,"parameters"),schema=resolve(p.schema,"schemas");
  if(typeof p.name!=="string"||!(/^[a-zA-Z0-9_.-]{1,100}$/.test(p.name))||(p.in!=="path"&&p.in!=="query")||!["string","number","integer","boolean"].includes(String(schema.type)))throw Error("Unsupported parameter");
  if(p.content||p.allowReserved===true||p.style!==undefined&&p.style!==(p.in==="path"?"simple":"form")||p.explode!==undefined&&p.explode!==(p.in==="query"))throw Error("Unsupported parameter serialization");
  if(p.in==="path"&&p.required!==true)throw Error("Path parameter must be required");
  return {name:p.name,in:p.in,required:p.required===true,type:schema.type as Parameter["type"]};
 }
 for(const [path,item] of Object.entries(doc.paths)){
  if(!obj(item))continue;
  for(const method of methods){
   if(!(method in item))continue;
   try{
    if(!/^\/[A-Za-z0-9_./{}-]{0,199}$/.test(path)||path.includes("..")||path.startsWith("//"))throw Error("Unsupported path");
    const op=item[method];if(!obj(op)||"$ref" in item||"$ref" in op||item.servers||op.servers)throw Error("Unsupported operation override");
    const params=new Map<string,Parameter>();
    for(const group of [item.parameters,op.parameters]){
     if(group===undefined)continue;if(!Array.isArray(group)||group.length>40)throw Error("Parameter limit");
     for(const raw of group){const p=parameter(raw);params.set(p.in+":"+p.name,p);}
    }
    const parameters=[...params.values()];
    const names=[...path.matchAll(/\{([^{}]+)\}/g)].map(m=>m[1]);
    if(path.replace(/\{[^{}]+\}/g,"").match(/[{}]/)||names.some(n=>!params.has("path:"+n))||parameters.some(p=>p.in==="path"&&!names.includes(p.name)))throw Error("Path parameters mismatch");
    let jsonBody=false;
    if(op.requestBody!==undefined){
     if(method==="get")throw Error("GET body unsupported");
     const body=resolve(op.requestBody,"requestBodies");
     if(!obj(body.content)||Object.keys(body.content).length!==1||!obj(body.content["application/json"]))throw Error("Only JSON request bodies supported");
     jsonBody=true;
    }
    const schemaHash=schemaFingerprint({operation:op,pathParameters:item.parameters??null,components:doc.components??null,security:doc.security??null,servers:doc.servers??null});
    if(!schemaHash)throw Error("Contract exceeds schema limits");
    if(result.operations.length>=100)throw Error("Operation limit");
    result.operations.push({method:method.toUpperCase(),path,parameters,jsonBody,schemaHash,executionAuthorized:false});
   }catch(e){result.unsupported.push({method:method.toUpperCase(),path:path.slice(0,200),reason:e instanceof Error?e.message:"Unsupported operation"});}
  }
 }
 return result;
}
