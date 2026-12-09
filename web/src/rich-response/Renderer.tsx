import {MediaView,MediaScope} from "./MediaView";
import {ControlView} from "./ControlView";
import {NavigationView} from "./NavigationView";
import {StandaloneFieldView} from "./StandaloneFieldView";
import {LayoutView,IndicatorView} from "./LayoutIndicatorsView";
import {ExchangePanel} from "./ExchangePanel";
import {DashboardView} from "./DashboardView";
import {ComparisonView} from "./ComparisonView";
import {PlanningView} from "./PlanningView";
import {GeoView} from "./GeoView";
import {DiagramView} from "./DiagramView";
import {CalculatorView} from "./CalculatorView";
import {QuizView,PollView} from "./QuizPollView";
import {FormView} from "./FormView";
import {DataGridView} from "./DataGridView";
import {SankeyView} from "./SankeyView";
import {AdvancedChartView} from "./AdvancedChartView";
import {ChartView} from "./ChartView";
import type { ReactNode } from "react";
import { parseRichResponse, type Block } from "./contract";
type Registry = { [K in Block["type"]]: (block: Extract<Block,{type:K}>) => ReactNode };
const registry: Registry = {
 "image": b => <MediaView spec={b}/>,
 "gallery": b => <MediaView spec={b}/>,
 "video": b => <MediaView spec={b}/>,
 "audio": b => <MediaView spec={b}/>,
 "document-preview": b => <MediaView spec={b}/>,
 "code-preview": b => <MediaView spec={b}/>,
 "svg-preview": b => <MediaView spec={b}/>,
 "carousel": b => <MediaView spec={b}/>,
 "media-caption": b => <MediaView spec={b}/>,
 "file-card": b => <MediaView spec={b}/>,

 "button": b => <ControlView spec={b}/>,
 "toggle": b => <ControlView spec={b}/>,
 "slider": b => <ControlView spec={b}/>,
 "search": b => <ControlView spec={b}/>,
 "filter": b => <ControlView spec={b}/>,
 "sort": b => <ControlView spec={b}/>,
 "reset": b => <ControlView spec={b}/>,
 "copy": b => <ControlView spec={b}/>,
 "download": b => <ControlView spec={b}/>,
 "expand": b => <ControlView spec={b}/>,
 "collapse": b => <ControlView spec={b}/>,
 "refresh": b => <ControlView spec={b}/>,
 "increment": b => <ControlView spec={b}/>,
 "decrement": b => <ControlView spec={b}/>,
 "submit": b => <ControlView spec={b}/>,

 "breadcrumb": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "pagination": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "stepper": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "menu": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "sidebar": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "toolbar": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "link": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "anchor": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "segmented-navigation": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,
 "command-menu": b => <NavigationView spec={b} render={child=><BlockView block={child}/>}/>,

 "text-input": b => <StandaloneFieldView spec={b}/>,
 "number-input": b => <StandaloneFieldView spec={b}/>,
 "email-input": b => <StandaloneFieldView spec={b}/>,
 "password-input": b => <StandaloneFieldView spec={b}/>,
 "textarea": b => <StandaloneFieldView spec={b}/>,
 "select": b => <StandaloneFieldView spec={b}/>,
 "multiselect": b => <StandaloneFieldView spec={b}/>,
 "checkbox": b => <StandaloneFieldView spec={b}/>,
 "radio": b => <StandaloneFieldView spec={b}/>,
 "date-input": b => <StandaloneFieldView spec={b}/>,
 "time-input": b => <StandaloneFieldView spec={b}/>,
 "file-input": b => <StandaloneFieldView spec={b}/>,
 "range-input": b => <StandaloneFieldView spec={b}/>,
 "color-input": b => <StandaloneFieldView spec={b}/>,

 "row": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "column": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "grid": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "card": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "divider": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "spacer": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "tabs": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "accordion": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "section": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "split": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "stack": b => <LayoutView spec={b} render={child=><BlockView block={child}/>}/>,
 "badge": b => <IndicatorView spec={b}/>,
 "status": b => <IndicatorView spec={b}/>,
 "progress": b => <IndicatorView spec={b}/>,
 "rating": b => <IndicatorView spec={b}/>,
 "trend": b => <IndicatorView spec={b}/>,
 "delta": b => <IndicatorView spec={b}/>,
 "counter": b => <IndicatorView spec={b}/>,
 "score": b => <IndicatorView spec={b}/>,
 "alert": b => <IndicatorView spec={b}/>,
 "notification": b => <IndicatorView spec={b}/>,
 "stat-card": b => <IndicatorView spec={b}/>,
 dashboard: b => <DashboardView spec={b} renderBlock={child=><BlockView block={child}/>}/>,
 comparison: b => <ComparisonView spec={b}/>,
 timeline: b => <PlanningView plan={b}/>,
 calendar: b => <PlanningView plan={b}/>,
 kanban: b => <PlanningView plan={b}/>,
 map: b => <GeoView geo={b}/>,
 choropleth: b => <GeoView geo={b}/>,
 flowchart: b => <DiagramView diagram={b}/>,
 mindmap: b => <DiagramView diagram={b}/>,
 orgchart: b => <DiagramView diagram={b}/>,
 calculator: b => <CalculatorView spec={b}/>,
 simulator: b => <CalculatorView spec={b}/>,
 quiz: b => <QuizView quiz={b}/>,
 poll: b => <PollView poll={b}/>,
 form: b => <FormView form={b}/>,
 "data-grid": b => <DataGridView grid={b}/>,
 sankey: b => <SankeyView chart={b}/>,
 "histogram": b => <AdvancedChartView chart={b}/>,
 "heatmap": b => <AdvancedChartView chart={b}/>,
 "radar-chart": b => <AdvancedChartView chart={b}/>,
 "bubble-chart": b => <AdvancedChartView chart={b}/>,
 "treemap": b => <AdvancedChartView chart={b}/>,
 "waterfall": b => <AdvancedChartView chart={b}/>,
 "funnel": b => <AdvancedChartView chart={b}/>,
 "boxplot": b => <AdvancedChartView chart={b}/>,
 "candlestick": b => <AdvancedChartView chart={b}/>,
 "gauge": b => <AdvancedChartView chart={b}/>,
 "network-chart": b => <AdvancedChartView chart={b}/>,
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
  case "image": return registry["image"](block);
  case "gallery": return registry["gallery"](block);
  case "video": return registry["video"](block);
  case "audio": return registry["audio"](block);
  case "document-preview": return registry["document-preview"](block);
  case "code-preview": return registry["code-preview"](block);
  case "svg-preview": return registry["svg-preview"](block);
  case "carousel": return registry["carousel"](block);
  case "media-caption": return registry["media-caption"](block);
  case "file-card": return registry["file-card"](block);
  case "button": return registry["button"](block);
  case "toggle": return registry["toggle"](block);
  case "slider": return registry["slider"](block);
  case "search": return registry["search"](block);
  case "filter": return registry["filter"](block);
  case "sort": return registry["sort"](block);
  case "reset": return registry["reset"](block);
  case "copy": return registry["copy"](block);
  case "download": return registry["download"](block);
  case "expand": return registry["expand"](block);
  case "collapse": return registry["collapse"](block);
  case "refresh": return registry["refresh"](block);
  case "increment": return registry["increment"](block);
  case "decrement": return registry["decrement"](block);
  case "submit": return registry["submit"](block);
  case "breadcrumb": return registry["breadcrumb"](block);
  case "pagination": return registry["pagination"](block);
  case "stepper": return registry["stepper"](block);
  case "menu": return registry["menu"](block);
  case "sidebar": return registry["sidebar"](block);
  case "toolbar": return registry["toolbar"](block);
  case "link": return registry["link"](block);
  case "anchor": return registry["anchor"](block);
  case "segmented-navigation": return registry["segmented-navigation"](block);
  case "command-menu": return registry["command-menu"](block);
  case "text-input": return registry["text-input"](block);
  case "number-input": return registry["number-input"](block);
  case "email-input": return registry["email-input"](block);
  case "password-input": return registry["password-input"](block);
  case "textarea": return registry["textarea"](block);
  case "select": return registry["select"](block);
  case "multiselect": return registry["multiselect"](block);
  case "checkbox": return registry["checkbox"](block);
  case "radio": return registry["radio"](block);
  case "date-input": return registry["date-input"](block);
  case "time-input": return registry["time-input"](block);
  case "file-input": return registry["file-input"](block);
  case "range-input": return registry["range-input"](block);
  case "color-input": return registry["color-input"](block);
  case "row": return registry["row"](block);
  case "column": return registry["column"](block);
  case "grid": return registry["grid"](block);
  case "card": return registry["card"](block);
  case "divider": return registry["divider"](block);
  case "spacer": return registry["spacer"](block);
  case "tabs": return registry["tabs"](block);
  case "accordion": return registry["accordion"](block);
  case "section": return registry["section"](block);
  case "split": return registry["split"](block);
  case "stack": return registry["stack"](block);
  case "badge": return registry["badge"](block);
  case "status": return registry["status"](block);
  case "progress": return registry["progress"](block);
  case "rating": return registry["rating"](block);
  case "trend": return registry["trend"](block);
  case "delta": return registry["delta"](block);
  case "counter": return registry["counter"](block);
  case "score": return registry["score"](block);
  case "alert": return registry["alert"](block);
  case "notification": return registry["notification"](block);
  case "stat-card": return registry["stat-card"](block);
  case "dashboard": return registry.dashboard(block);
  case "comparison": return registry.comparison(block);
  case "timeline": return registry.timeline(block);
  case "calendar": return registry.calendar(block);
  case "kanban": return registry.kanban(block);
  case "map": return registry.map(block);
  case "choropleth": return registry.choropleth(block);
  case "flowchart": return registry.flowchart(block);
  case "mindmap": return registry.mindmap(block);
  case "orgchart": return registry.orgchart(block);
  case "calculator": return registry.calculator(block);
  case "simulator": return registry.simulator(block);
  case "quiz": return registry.quiz(block);
  case "poll": return registry.poll(block);
  case "form": return registry.form(block);
  case "data-grid": return registry["data-grid"](block);
  case "sankey": return registry.sankey(block);
  case "histogram": return registry["histogram"](block);
  case "heatmap": return registry["heatmap"](block);
  case "radar-chart": return registry["radar-chart"](block);
  case "bubble-chart": return registry["bubble-chart"](block);
  case "treemap": return registry["treemap"](block);
  case "waterfall": return registry["waterfall"](block);
  case "funnel": return registry["funnel"](block);
  case "boxplot": return registry["boxplot"](block);
  case "candlestick": return registry["candlestick"](block);
  case "gauge": return registry["gauge"](block);
  case "network-chart": return registry["network-chart"](block);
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
export function RichResponseRenderer({payload,fallback,mediaAssets}:{payload:unknown;fallback:ReactNode;mediaAssets?:ReadonlyMap<string,Blob>}) {
 let response;
 try { response=parseRichResponse(payload); } catch { return <>{fallback}</>; }
 return <div style={{display:"grid",gap:12,minWidth:0}}><MediaScope key={JSON.stringify(response)} assets={mediaAssets}>{response.blocks.map((block,i)=><BlockView key={i} block={block}/>)}</MediaScope><ExchangePanel key={JSON.stringify(response)} response={response} renderImported={r=><MediaScope key={JSON.stringify(r)}><div style={{display:"grid",gap:12,minWidth:0}}>{r.blocks.map((block,i)=><BlockView key={i} block={block}/>)}</div></MediaScope>}/></div>;
}
