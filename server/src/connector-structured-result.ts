import { boundedJson, type Json } from "./workflow-data.js";

export type ConnectorStructuredResult={source:"mcp"|"http-json"|"native-text"|"social-local";value:Json;trust:"external-untrusted"};
export type ConnectorToolResult={text:string;isError:boolean;structured?:ConnectorStructuredResult};
/** The native tool path keeps its existing text. A separate bounded value is available to future typed consumers.
 * Never infer structured output from arbitrary MCP text or provider error responses.
 */
export function structuredResult(source:ConnectorStructuredResult["source"],value:unknown,isError=false):ConnectorStructuredResult|undefined{
 if(isError||value===undefined)return undefined;
 try{return {source,value:boundedJson(value),trust:"external-untrusted"};}catch{return undefined;}
}
/** A built-in app read (Gmail, Slack...): the same already-sanitised, bounded text the agent sees, wrapped verbatim as
 * {text,summary}. It is an envelope around text, not typed fields: nothing is parsed or inferred from the vendor's answer. */
export function nativeTextResult(text:string,summary:string):ConnectorStructuredResult|undefined{
 return structuredResult("native-text",{text,summary});
}
export function mcpResult(value:unknown):ConnectorToolResult{
 if(!value||typeof value!=="object"||Array.isArray(value))return {text:"Unsupported MCP result.",isError:true};
 const res=value as Record<string,unknown>;
 // The SDK may return a legacy toolResult envelope. Do not silently interpret it as a successful empty result.
 if(!Array.isArray(res.content)&&res.structuredContent===undefined)return {text:"Unsupported MCP result.",isError:true};
 const parts=Array.isArray(res.content)?res.content:[];
 const text=parts.map(p=>p&&typeof p==="object"&&p.type==="text"&&typeof p.text==="string"?p.text:"["+String(p?.type??"unknown")+" content]").join("\n")||JSON.stringify(res.structuredContent??{});
 const isError=res.isError===true;
 const structured=structuredResult("mcp",res.structuredContent,isError);
 return {text:text.length>60000?text.slice(0,60000)+"\n…[truncated]":text,isError,...(structured?{structured}:{})};
}
/** Bounded response read, including chunked responses. An incomplete body is never parsed as JSON. */
export async function boundedResponseText(response:Response,maxBytes=256000):Promise<{text:string;truncated:boolean}>{
 if(!response.body)return {text:"",truncated:false};
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];
 let total=0,truncated=false;
 try{
  for(;;){
   const part=await reader.read();if(part.done)break;
   const available=maxBytes-total;
   if(part.value.byteLength>available){
    if(available>0)chunks.push(part.value.subarray(0,available));
    truncated=true;await reader.cancel().catch(()=>{});break;
   }
   chunks.push(part.value);total+=part.value.byteLength;
  }
 }finally{reader.releaseLock();}
 return {text:Buffer.concat(chunks).toString("utf8"),truncated};
}
/** A provider may have performed a write even when its response was lost or returned 5xx. */
export class ConnectorOutcomeUnknown extends Error{
 constructor(message:string,cause?:unknown){super(message,{cause});this.name="ConnectorOutcomeUnknown";}
}
export function httpStructuredResult(text:string,contentType:string,status:number,truncated:boolean,scrub:(value:string)=>string):ConnectorStructuredResult|undefined{
 if(truncated||status<200||status>=300||!/(?:\/json|\+json)(?:\s*;|$)/i.test(contentType))return undefined;
 try{
  if(scrub(text)!==text)return undefined;
  const value=JSON.parse(text);
  if(scrub(JSON.stringify(value))!==JSON.stringify(value))return undefined;
  return structuredResult("http-json",value);
 }catch{return undefined;}
}
