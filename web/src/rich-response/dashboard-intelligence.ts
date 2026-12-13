import {type DashboardBlock,type DashboardSource,type Aggregate} from "./dashboard-contract.ts";
import {aggregateRows,filterSource,type DashboardFilter} from "./dashboard-engine.ts";
import {parseRichResponse} from "./contract.ts";
import {day,dateFromDay} from "./planning-contract.ts";
export function sourceCoverage(source:DashboardSource,filter:DashboardFilter){
 const rows=filterSource(source,filter),measured=rows.filter(r=>r.value!==null).length;
 return {rows:rows.length,measured,missing:rows.length-measured,coverage:rows.length?100*measured/rows.length:null};
}
export function comparePeriods(source:DashboardSource,filter:DashboardFilter,op:Aggregate){
 if(!filter.from||!filter.to)throw new Error("Explicit dates required");
 const start=day(filter.from),end=day(filter.to),duration=end-start+1;
 if(duration<1||duration>3660)throw new Error("Invalid period");
 const previous={...filter,from:dateFromDay(start-duration),to:dateFromDay(start-1)};
 const currentRows=filterSource(source,filter),previousRows=filterSource(source,previous);
 const current=aggregateRows(currentRows,op),prior=aggregateRows(previousRows,op);
 const delta=current===null||prior===null?null:current-prior;
 return {current,prior,delta,percent:delta===null||prior===null||prior<=0?null:100*delta/prior,previous,currentCoverage:sourceCoverage(source,filter),previousCoverage:sourceCoverage(source,previous)};
}
export type DashboardRevision={revision:number;dashboard:DashboardBlock};
export function prepareSourceReplacement(state:DashboardRevision,expected:number,sourceId:string,json:string){
 if(expected!==state.revision)throw new Error("Revision conflict");
 if(typeof json!=="string"||json.length>2000000)throw new Error("Source input limit");
 const before=state.dashboard.sources.find(s=>s.id===sourceId);if(!before)throw new Error("Unknown source");
 const next=JSON.parse(json) as unknown;
 if(!next||typeof next!=="object"||Array.isArray(next))throw new Error("Invalid source");
 const raw=next as Record<string,unknown>;
 if(raw.id!==sourceId||raw.unit!==before.unit)throw new Error("Source ID and unit must be unchanged");
 const candidate={...state.dashboard,sources:state.dashboard.sources.map(s=>s.id===sourceId?next:s)};
 const parsed=parseRichResponse({version:1,blocks:[candidate]}).blocks[0];
 if(parsed.type!=="dashboard")throw new Error("Invalid dashboard");
 const after=parsed.sources.find(s=>s.id===sourceId)!;
 if(after.asOf<before.asOf)throw new Error("Older source snapshot");
 return {expected,sourceId,oldRows:before.rows.length,newRows:after.rows.length,oldAsOf:before.asOf,newAsOf:after.asOf,dashboard:parsed};
}
export function applySourceReplacement(state:DashboardRevision,expected:number,sourceId:string,json:string):DashboardRevision{
 const preview=prepareSourceReplacement(state,expected,sourceId,json);return {revision:state.revision+1,dashboard:preview.dashboard};
}
export function sourceDiagnostics(source:DashboardSource,filter:DashboardFilter,referenceDate:string){
 const ageDays=day(referenceDate)-day(source.asOf),coverage=sourceCoverage(source,filter);
 const flags:string[]=[];if(ageDays<0)flags.push("snapshot-after-reference-date");if(!coverage.rows)flags.push("no-matching-rows");if(coverage.missing)flags.push("missing-measurements");
 return {sourceId:source.id,ageDays,...coverage,flags};
}
