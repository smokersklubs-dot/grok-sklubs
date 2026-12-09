import type {DashboardBlock,Aggregate} from "./dashboard-contract.ts";
import {emptyFilter,type DashboardFilter} from "./dashboard-engine.ts";
import {parseKpis,evaluateKpis,relateSources,dimensionalSummary,type KpiDefinition} from "./bi-model.ts";
import {analyzeSeries,evaluateTargets,type Target} from "./bi-statistics.ts";
export type BIConfig={version:1;kpis:KpiDefinition[];targets:Target[]};
export type BIWorkspace={revision:number;config:BIConfig;past:BIConfig[];future:BIConfig[]};
export const emptyBIConfig=():BIConfig=>({version:1,kpis:[],targets:[]});
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid BI configuration");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid BI configuration keys");return o;}
export function parseBIConfig(d:DashboardBlock,raw:unknown):BIConfig{
 const o=exact(raw,["version","kpis","targets"]);if(o.version!==1||!Array.isArray(o.targets)||o.targets.length>24)throw new Error("Invalid BI configuration");
 const kpis=parseKpis(d,o.kpis),targets=Array.from(o.targets,v=>{const t=exact(v,["kpiId","op","threshold"]);if(typeof t.kpiId!=="string"||(t.op!=="gte"&&t.op!=="lte")||typeof t.threshold!=="number"||!Number.isFinite(t.threshold))throw new Error("Invalid target");return {kpiId:t.kpiId,op:t.op,threshold:t.threshold} as Target;});
 evaluateTargets(evaluateKpis(d,kpis,emptyFilter()),targets);
 return {version:1,kpis,targets};
}
export function createBIWorkspace():BIWorkspace{return {revision:0,config:emptyBIConfig(),past:[],future:[]};}
export function previewBIConfig(d:DashboardBlock,state:BIWorkspace,expected:number,json:string){
 if(expected!==state.revision)throw new Error("Revision conflict");
 if(typeof json!=="string"||json.length>64000)throw new Error("Configuration size limit");
 return parseBIConfig(d,JSON.parse(json));
}
export function commitBIConfig(d:DashboardBlock,state:BIWorkspace,expected:number,json:string):BIWorkspace{
 const config=previewBIConfig(d,state,expected,json);return {revision:state.revision+1,config,past:[...state.past,state.config].slice(-20),future:[]};
}
export function historyBIConfig(state:BIWorkspace,dir:"undo"|"redo"):BIWorkspace{
 const undo=dir==="undo",src=undo?state.past:state.future;if(!src.length)return state;
 return {revision:state.revision+1,config:src[src.length-1],past:undo?src.slice(0,-1):[...state.past,state.config].slice(-20),future:undo?[...state.future,state.config].slice(-20):src.slice(0,-1)};
}
export type AnalysisSelection={sourceId:string;relatedSourceId:string;aggregate:Aggregate;horizon:number};
export function buildBIReport(d:DashboardBlock,filter:DashboardFilter,state:BIWorkspace,selection:AnalysisSelection){
 const config=parseBIConfig(d,state.config),kpis=evaluateKpis(d,config.kpis,filter),targets=evaluateTargets(kpis,config.targets);
 const source=d.sources.find(s=>s.id===selection.sourceId);if(!source)throw new Error("Unknown analysis source");
 const analysis=analyzeSeries(source,filter,selection.aggregate,selection.horizon),dimensions=dimensionalSummary(source,filter,selection.aggregate);
 const relationship=selection.relatedSourceId?relateSources(d,source.id,selection.relatedSourceId,filter,selection.aggregate):null;
 const flags=[...targets.filter(t=>t.status!=="met").map(t=>({kind:"target",id:t.kpiId,status:t.status})),...analysis.anomalies.map(p=>({kind:"outlier",date:p.date,value:p.value})),...(analysis.excludedIncomplete?[{kind:"incomplete-observations",count:analysis.excludedIncomplete}]:[])];
 return {version:1,revision:state.revision,filter,selection,config,kpis,targets,analysis,dimensions,relationship,flags,provenance:d.sources.map(s=>({id:s.id,label:s.label,unit:s.unit,attribution:s.attribution,asOf:s.asOf})),limitations:["Supplied snapshots are not independently verified.","Matching unit labels do not establish comparable definitions.","Dates without observations are not zeros.","Flags are deterministic diagnostics, not causal findings.","No scheduled or external action."]};
}
