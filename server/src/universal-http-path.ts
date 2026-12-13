/** Conservative URL path expansion for approved HTTP GET templates.
 * Only whole-segment variables and ASCII unreserved identifier values are accepted.
 * No URL, query, slash, encoding, traversal or arbitrary header supplied by a caller.
 */
const forbidden=new Set(["__proto__","constructor","prototype"]);
export function templateParameters(path:string):string[]|null{
 if(typeof path!=="string"||path.length>200||!path.startsWith("/")||path.includes("//")||path.includes(".."))return null;
 const names:string[]=[];
 for(const segment of path.slice(1).split("/")){
  const match=/^\{([A-Za-z_][A-Za-z0-9_-]{0,59})\}$/.exec(segment);
  if(match){
   const name=match[1]!;
   if(forbidden.has(name)||names.includes(name)||names.length>=12)return null;
   names.push(name);
  }else if(!/^[A-Za-z0-9_.-]*$/.test(segment)||segment===".")return null;
 }
 return names;
}
export function expandReadPath(template:string,args:unknown):string{
 const names=templateParameters(template);
 if(!names||!args||typeof args!=="object"||Array.isArray(args))throw Error("Unsupported HTTP read parameters.");
 const input=args as Record<string,unknown>;
 if(Object.keys(input).length!==names.length||names.some(n=>!Object.prototype.hasOwnProperty.call(input,n)))throw Error("HTTP path parameters mismatch.");
 const result=template.replace(/\{([^{}]+)\}/g,(_match,name:string)=>{
  const v=input[name];
  if(typeof v!=="string"||!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,119}$/.test(v)||v.includes(".."))throw Error("Unsafe HTTP path parameter.");
  return v;
 });
 if(result.length>1000||templateParameters(result)?.length!==0)throw Error("HTTP path limit exceeded.");
 return result;
}
