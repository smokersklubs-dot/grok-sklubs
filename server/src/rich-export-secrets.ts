import { findSecrets } from "./shared.js";

/** Export review for validated JSON-like data. Returns counts only, never matched secret values.
 * This is heuristic, not a proof that a document is safe to share.
 */
export function countExportSecretMatches(value:unknown):number {
  const stack:unknown[]=[value];let count=0,nodes=0;
  while(stack.length){const v=stack.pop();if(++nodes>250000)throw new Error("Export review limit");
    if(typeof v==="string"){count+=findSecrets(v).length;continue;}
    if(Array.isArray(v)){for(const item of v)stack.push(item);continue;}
    if(v&&typeof v==="object"){for(const [k,item] of Object.entries(v)){count+=findSecrets(k).length;stack.push(item);}}
  }
  return count;
}

