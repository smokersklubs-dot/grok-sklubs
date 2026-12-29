import { appsAllowed } from "./permission-presets.js";
import { randomUUID } from "node:crypto";
import { bots } from "../store.js";
import { universalCapabilitySources } from "../universal-capability-source.js";
import { bindUniversalRead } from "../universal-read-binding.js";
import type { Turn } from "./loop.js";
import type { ToolOutput } from "./tools.js";
import type { ToolUseBlock } from "../llm/types.js";

/** Only an existing native turn may invoke this adapter. Never builds a synthetic turn,
 * creates an approval, invokes a connector directly, or retries an operation. */
export async function dispatchUniversalRead(turn:Turn,id:string,hash:string,args:unknown):Promise<{attempted:boolean;output:ToolOutput}>{
 const reject=()=>({attempted:false,output:{content:"Universal read unavailable, changed, or requires separate authorization. Nothing was dispatched.",isError:true} satisfies ToolOutput});
 const prepare=()=>{
  const current=bots.owned(turn.user.id,turn.bot.id);
  if(turn.signal.aborted||!current||current.generation!==turn.generation||!appsAllowed(current))throw Error("Turn unavailable.");
  return bindUniversalRead(universalCapabilitySources(turn.user.id,turn.bot.id),id,hash,args,turn);
 };
 let binding;
 try{binding=prepare();}catch{return reject();}
 const { authorize }=await import("./authorize.js");
 const { bindCall }=await import("./bind.js");
 const { actionHash }=await import("./executions.js");
 const { runReserved }=await import("./loop.js");
 const call:ToolUseBlock={type:"tool_use",id:"uc_"+randomUUID(),name:binding.name,input:binding.input};
 await bindCall(turn,call);
 const approvedHash=actionHash(call.name,call.input);
 const verdict=await authorize(turn,call);
 if(verdict.kind!=="allow"||turn.signal.aborted)return reject();
 try{
  const fresh=prepare();
  if(fresh.name!==call.name||actionHash(fresh.name,fresh.input)!==approvedHash||actionHash(call.name,call.input)!==approvedHash)return reject();
 }catch{return reject();}
 return {attempted:true,output:await runReserved(turn,call,verdict.grant,"",approvedHash,()=>{})};
}
