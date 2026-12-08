import type { ReactNode } from "react";
import { parseRichResponse, type Block } from "./contract";
type Registry = { [K in Block["type"]]: (block: Extract<Block,{type:K}>) => ReactNode };
const registry: Registry = {
 text: b => <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{b.text}</p>,
 metric: b => <dl style={{overflowWrap:"anywhere"}}><dt>{b.label}</dt><dd style={{fontWeight:600,marginInlineStart:0}}>{b.value}</dd></dl>,
 table: b => <div style={{overflowX:"auto",maxWidth:"100%"}} tabIndex={0} role="region" aria-label="Table">
  <table style={{borderCollapse:"collapse",width:"100%"}}><thead><tr>{b.columns.map((c,i)=><th key={i} scope="col" style={{textAlign:"start",padding:8}}>{c}</th>)}</tr></thead>
  <tbody>{b.rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j} style={{padding:8,overflowWrap:"anywhere"}}>{c}</td>)}</tr>)}</tbody></table>
 </div>,
 group: b => <div style={{display:"grid",gap:12,minWidth:0}}>{b.children.map((c,i)=><BlockView key={i} block={c}/>)}</div>
};
function BlockView({block}:{block:Block}) {
 switch(block.type) {
  case "text": return registry.text(block);
  case "metric": return registry.metric(block);
  case "table": return registry.table(block);
  case "group": return registry.group(block);
 }
}
export function RichResponseRenderer({payload,fallback}:{payload:unknown;fallback:ReactNode}) {
 let response;
 try { response=parseRichResponse(payload); } catch { return <>{fallback}</>; }
 return <div style={{display:"grid",gap:12,minWidth:0}}>{response.blocks.map((block,i)=><BlockView key={i} block={block}/>)}</div>;
}
