export type TerminalFrame = {type:"input"; id:number; value:unknown} | {type:"refresh"};
export function parseTerminalFrame(raw: string): TerminalFrame | null {
  if(Buffer.byteLength(raw)>8192) return null;
  try {
    const o=JSON.parse(raw);
    if(!o || typeof o!=="object" || Array.isArray(o)) return null;
    if(o.type==="refresh" && Object.keys(o).length===1) return {type:"refresh"};
    if(o.type==="input" && Object.keys(o).length===3 && Number.isSafeInteger(o.id) && o.id>0 && Object.hasOwn(o,"value"))
      return {type:"input",id:o.id,value:o.value};
  } catch { /* malformed input */ }
  return null;
}
