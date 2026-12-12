import type {DashboardBlock,DashboardRow,DashboardSource,DashboardWidget,Aggregate} from "./dashboard-contract.ts";
import type {Block} from "./contract.ts";
import {day} from "./planning-contract.ts";
export type DashboardFilter={from:string;to:string;category:string};
export const emptyFilter=():DashboardFilter=>({from:"",to:"",category:""});
export function filterSource(source:DashboardSource,f:DashboardFilter){
 if(f.from)day(f.from);if(f.to)day(f.to);if(f.from&&f.to&&f.from>f.to)throw new Error("Invalid date range");
 return source.rows.filter(r=>(!f.from||r.date>=f.from)&&(!f.to||r.date<=f.to)&&(!f.category||r.category===f.category));
}
export function aggregateRows(rows:DashboardRow[],op:Aggregate){
 const values=rows.flatMap(r=>r.value===null?[]:[r.value]);
 if(op==="count")return rows.length;
 if(!values.length)return null;
 const sum=values.reduce((a,b)=>a+b,0);return op==="sum"?sum:sum/values.length;
}
export function materializeWidget(d:DashboardBlock,w:DashboardWidget,f:DashboardFilter):Block{
 if(w.kind==="embedded")return w.block;
 const source=d.sources.find(s=>s.id===w.sourceId);if(!source)throw new Error("Missing source");
 const rows=filterSource(source,f);
 const unit=w.aggregate==="count"?"rows":source.unit;
 if(w.kind==="kpi"){const v=aggregateRows(rows,w.aggregate);return {type:"metric",label:w.title,value:v===null?"Unavailable":v.toLocaleString(undefined,{maximumFractionDigits:2})+(unit?" "+unit:"")};}
 if(w.kind==="table")return {type:"data-grid",title:w.title,columns:[{id:"date",label:"Date",kind:"text",editable:false},{id:"category",label:"Category",kind:"text",editable:false},{id:"label",label:"Label",kind:"text",editable:false},{id:"value",label:source.unit?"Value ("+source.unit+")":"Value",kind:"number",editable:false}],rows:rows.map(r=>({id:r.id,cells:[r.date,r.category,r.label,r.value]}))};
 const groups=new Map<string,DashboardRow[]>();for(const r of rows){const k=w.groupBy==="date"?r.date:r.category;const g=groups.get(k)??[];g.push(r);groups.set(k,g);}
 const points=[...groups].sort(([a],[b])=>a.localeCompare(b)).flatMap(([label,rs])=>{const value=aggregateRows(rs,w.aggregate);return value===null?[]:[{label,value}];});
 if(!points.length)return {type:"text",text:"No data for these filters."};
 if(points.length>200)return {type:"text",text:"More than 200 groups; narrow the filters to render this chart."};
 return {type:w.kind==="line"?"line-chart":"bar-chart",title:(w.title+(unit?" ("+unit+")":"")).slice(0,200),points};
}
export function dashboardSnapshot(d:DashboardBlock,f:DashboardFilter){
 return {version:1,dashboard:d,filter:f,widgets:d.widgets.map(w=>({id:w.id,kind:w.kind,block:materializeWidget(d,w,f)}))};
}
export function moveWidget(widgets:DashboardWidget[],id:string,delta:-1|1){const i=widgets.findIndex(w=>w.id===id),j=i+delta;if(i<0||j<0||j>=widgets.length)return widgets;const next=[...widgets];[next[i],next[j]]=[next[j],next[i]];return next;}
