// Defense in depth for JSON-like inputs before any component parser runs.
export const RESPONSE_LIMITS={nodes:250000,depth:40,textUnits:2000000,arrayLength:50000,objectKeys:128} as const;
export function assertInertResponse(input:unknown){
 const stack:{value:unknown;depth:number}[]=[{value:input,depth:0}];let nodes=0,text=0;
 const fail=():never=>{throw new Error("Invalid or oversized response payload");};
 while(stack.length){
  const {value:v,depth}=stack.pop()!;
  if(++nodes>RESPONSE_LIMITS.nodes||depth>RESPONSE_LIMITS.depth)return fail();
  if(v===null||typeof v==="boolean")continue;
  if(typeof v==="number"){if(!Number.isFinite(v))return fail();continue;}
  if(typeof v==="string"){text+=v.length;if(text>RESPONSE_LIMITS.textUnits)return fail();continue;}
  if(typeof v!=="object")return fail();
  const o=v as object,proto=Object.getPrototypeOf(o),array=Array.isArray(o);
  if(array?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)return fail();
  if(array&&o.length>RESPONSE_LIMITS.arrayLength)return fail();
  const keys=Reflect.ownKeys(o);
  if(array?keys.length!==o.length+1:keys.length>RESPONSE_LIMITS.objectKeys)return fail();
  for(const key of keys){
   if(array&&key==="length")continue;
   if(typeof key!=="string"||key==="__proto__"||key==="prototype"||key==="constructor"||array&&(!/^(0|[1-9][0-9]*)$/.test(key)||Number(key)>=o.length))return fail();
   const desc=Object.getOwnPropertyDescriptor(o,key);
   if(!desc||!desc.enumerable||!("value" in desc))return fail();
   text+=key.length;if(text>RESPONSE_LIMITS.textUnits||stack.length+nodes>=RESPONSE_LIMITS.nodes)return fail();
   stack.push({value:desc.value,depth:depth+1});
  }
 }
}
