import {parseMedia,type MediaBlock} from "./media-contract.ts";
import {parseControl,type ControlBlock} from "./control-contract.ts";
import {parseNavigation,type NavigationBlock} from "./navigation-contract.ts";
import {parseStandaloneField,type StandaloneFieldBlock} from "./standalone-fields.ts";
import {assertInertResponse} from "./response-safety.ts";
import {parseLayout,parseIndicator,type LayoutBlock,type IndicatorBlock} from "./layout-indicators.ts";
import {parseDashboard, type DashboardBlock} from "./dashboard-contract.ts";
import {parseComparisonBlock, type ComparisonBlock} from "./comparison-contract.ts";
import {parsePlanning, type PlanningBlock} from "./planning-contract.ts";
import {parseGeo, type GeoBlock} from "./geo-contract.ts";
import {parseDiagram, type DiagramBlock} from "./diagram-contract.ts";
import {parseCalculator, type CalculatorBlock} from "./calculator-contract.ts";
import {parseQuizPoll, type QuizPoll} from "./quiz-poll.ts";
import {parseForm, type FormBlock} from "./form-contract.ts";
import {parseGrid, type DataGrid} from "./data-grid.ts";
import {parseAdvanced, type AdvancedBlock} from "./advanced-chart.ts";
import {parseChart, type ChartBlock} from "./chart-contract.ts";
// C01 candidate: dependency-free declarative contract; no runtime wiring.
export type Block = MediaBlock | ControlBlock | NavigationBlock | StandaloneFieldBlock | LayoutBlock | IndicatorBlock | DashboardBlock | ComparisonBlock | PlanningBlock | GeoBlock | DiagramBlock | CalculatorBlock | QuizPoll | FormBlock | DataGrid | Exclude<AdvancedBlock,{type:"choropleth"}> | ChartBlock | { type: "text"; text: string } | { type: "metric"; label: string; value: string } | { type: "table"; columns: string[]; rows: string[][] } | { type: "group"; children: Block[] };
export type RichResponse = { version: 1; blocks: Block[] };
export function parseRichResponse(input: unknown): RichResponse {
  assertInertResponse(input);
  let count = 0;
  let chars = 0;
  const fail = (): never => { throw new Error("Invalid rich response"); };
  const obj = (v: unknown): Record<string, unknown> => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return fail();
    const p = Object.getPrototypeOf(v);
    if (p !== Object.prototype && p !== null) return fail();
    return v as Record<string, unknown>;
  };
  const keys = (v: Record<string, unknown>, expected: string[]) => {
    if (Object.keys(v).length !== expected.length || expected.some(k => !Object.hasOwn(v,k))) fail();
  };
  const str = (v: unknown): string => {
    if (typeof v !== "string" || v.length > 4000) return fail();
    chars += v.length;
    if (chars > 100000) fail();
    return v;
  };
  const arr = (v: unknown, max: number): unknown[] => {
    if (!Array.isArray(v) || v.length > max) return fail();
    return v;
  };
  const block = (v: unknown, depth: number): Block => {
    if (++count > 100 || depth > 5) return fail();
    const o = obj(v);
    switch (o.type) {
      case "row": case "column": case "grid": case "card": case "divider": case "spacer": case "tabs": case "accordion": case "section": case "split": case "stack": return parseLayout(o,str,child=>block(child,depth+1));
      case "badge": case "status": case "progress": case "rating": case "trend": case "delta": case "counter": case "score": case "alert": case "notification": case "stat-card": return parseIndicator(o,str);
      case "text": keys(o,["type","text"]); return {type:"text",text:str(o.text)};
      case "metric": keys(o,["type","label","value"]); return {type:"metric",label:str(o.label),value:str(o.value)};
      case "group": keys(o,["type","children"]); return {type:"group",children:arr(o.children,50).map(c=>block(c,depth+1))};
      case "quiz": case "poll": return parseQuizPoll(o,str);
      case "calculator": case "simulator": return parseCalculator(o,str);
      case "flowchart": case "mindmap": case "orgchart": return parseDiagram(o,str);
      case "map": case "choropleth": return parseGeo(o,str);
      case "timeline": case "calendar": case "kanban": return parsePlanning(o,str);
      case "comparison": return parseComparisonBlock(o,str);
      case "dashboard": return parseDashboard(o,str,child=>block(child,depth+1));
      case "text-input": case "number-input": case "email-input": case "password-input": case "textarea": case "select": case "multiselect": case "checkbox": case "radio": case "date-input": case "time-input": case "file-input": case "range-input": case "color-input": return parseStandaloneField(o,str);
      case "breadcrumb": case "pagination": case "stepper": case "menu": case "sidebar": case "toolbar": case "link": case "anchor": case "segmented-navigation": case "command-menu": return parseNavigation(o,str,child=>block(child,depth+1));
      case "button": case "toggle": case "slider": case "search": case "filter": case "sort": case "reset": case "copy": case "download": case "expand": case "collapse": case "refresh": case "increment": case "decrement": case "submit": return parseControl(o,str);
      case "image": case "gallery": case "video": case "audio": case "document-preview": case "code-preview": case "svg-preview": case "carousel": case "media-caption": case "file-card": return parseMedia(o,str);
      case "form": return parseForm(o,str);
      case "data-grid": return parseGrid(o,str);
      case "table": {
        keys(o,["type","columns","rows"]);
        const columns=arr(o.columns,20).map(str);
        if (!columns.length) return fail();
        const rows=arr(o.rows,200).map(r=>{
          const cells=arr(r,20).map(str);
          if(cells.length!==columns.length) return fail();
          return cells;
        });
        return {type:"table",columns,rows};
      }
      case "line-chart": case "bar-chart": case "area-chart": case "pie-chart": case "scatter-chart": case "sparkline": return parseChart(o,str);
      case "sankey":
      case "histogram":
      case "heatmap":
      case "radar-chart":
      case "bubble-chart":
      case "treemap":
      case "waterfall":
      case "funnel":
      case "boxplot":
      case "candlestick":
      case "gauge":
      case "network-chart":
        return parseAdvanced(o,str) as Exclude<AdvancedBlock,{type:"choropleth"}>;
      default: return fail();
    }
  };
  const root=obj(input);
  keys(root,["version","blocks"]);
  if(root.version!==1) return fail();
  return {version:1,blocks:arr(root.blocks,50).map(b=>block(b,1))};
}
