import {ChartView} from "./ChartView";
import type { ReactNode } from "react";
import { parseRichResponse, type Block } from "./contract";
type Registry = { [K in Block["type"]]: (block: Extract<Block,{type:K}>) => ReactNode };
const registry: Registry = {
 "line-chart": b => <ChartView chart={b}/>,
 "bar-chart": b => <ChartView chart={b}/>,
 "area-chart": b => <ChartView chart={b}/>,
 "pie-chart": b => <ChartView chart={b}/>,
 "scatter-chart": b => <ChartView chart={b}/>,
 "sparkline": b => <ChartView chart={b}/>,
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
  case "line-chart": return registry["line-chart"](block);
  case "bar-chart": return registry["bar-chart"](block);
  case "area-chart": return registry["area-chart"](block);
  case "pie-chart": return registry["pie-chart"](block);
  case "scatter-chart": return registry["scatter-chart"](block);
  case "sparkline": return registry["sparkline"](block);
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
