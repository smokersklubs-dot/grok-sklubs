import type {DashboardSource,Aggregate} from "./dashboard-contract.ts";
import {aggregateRows,filterSource,type DashboardFilter} from "./dashboard-engine.ts";
import {day,dateFromDay} from "./planning-contract.ts";
import {quantile,linearRegression} from "./simulation-statistics.ts";
import type {KpiResult} from "./bi-model.ts";
export function dailySeries(s:DashboardSource,f:DashboardFilter,op:Aggregate){
 if(!["sum","mean","count"].includes(op))throw new Error("Invalid aggregation");
 const groups=new Map<string,ReturnType<typeof filterSource>>();
 for(const r of filterSource(s,f)){const g=groups.get(r.date)??[];g.push(r);groups.set(r.date,g);}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([date,rows])=>({date,value:aggregateRows(rows,op),complete:op==="count"||rows.every(r=>r.value!==null),rows:rows.length}));
}
export function analyzeSeries(s:DashboardSource,f:DashboardFilter,op:Aggregate,horizon=7){
 if(!Number.isInteger(horizon)||horizon<1||horizon>30)throw new Error("Forecast horizon");
 const series=dailySeries(s,f,op),observed=series.filter(p=>p.complete&&p.value!==null).map(p=>({date:p.date,value:p.value!}));
 const values=observed.map(p=>p.value).sort((a,b)=>a-b);
 const q1=values.length>=8?quantile(values,.25):null,q3=values.length>=8?quantile(values,.75):null;
 const fences=q1!==null&&q3!==null?{lower:q1-1.5*(q3-q1),upper:q3+1.5*(q3-q1)}:null;
 const anomalies=fences?observed.filter(p=>p.value<fences.lower||p.value>fences.upper):[];
 const origin=observed.length?day(observed[0].date):0;
 const trend=observed.length>=3?linearRegression(observed.map(p=>day(p.date)-origin),observed.map(p=>p.value)):null;
 const contiguous=observed.length>=7&&observed.length===series.length&&observed.every((p,i)=>day(p.date)===origin+i)&&(!f.from||f.from===observed[0].date)&&(!f.to||f.to===observed[observed.length-1].date);
 let forecast:{date:string;value:number}[]=[],backtestMAE:number|null=null;
 if(contiguous&&trend){
 const training=observed.slice(0,-2),fit=linearRegression(training.map((_,i)=>i),training.map(p=>p.value));
 backtestMAE=observed.slice(-2).reduce((sum,p,i)=>sum+Math.abs(p.value-(fit.intercept+fit.slope*(training.length+i))),0)/2;
 forecast=Array.from({length:horizon},(_,i)=>({date:dateFromDay(origin+observed.length+i),value:trend.intercept+trend.slope*(observed.length+i)}));
 }
 return {series,observedCount:observed.length,excludedIncomplete:series.length-observed.length,fences,anomalies,trend,forecast,backtestMAE,method:"OLS on observed daily aggregates; IQR screening; projection only for contiguous complete observed days; no prediction intervals"};
}
export type Target={kpiId:string;op:"gte"|"lte";threshold:number};
export function evaluateTargets(results:KpiResult[],targets:Target[]){
 if(!Array.isArray(targets)||targets.length>24||new Set(targets.map(t=>t.kpiId)).size!==targets.length)throw new Error("Target limit");
 return targets.map(t=>{const r=results.find(r=>r.id===t.kpiId);if(!r||!["gte","lte"].includes(t.op)||typeof t.threshold!=="number"||!Number.isFinite(t.threshold)||Math.abs(t.threshold)>1e15)throw new Error("Invalid target");
 return {...t,label:r.label,unit:r.unit,value:r.value,status:r.value===null||r.missing>0?"unknown" as const:(t.op==="gte"?r.value>=t.threshold:r.value<=t.threshold)?"met" as const:"missed" as const};});
}
