import type {ComparisonBlock} from "./comparison-contract.ts";
import {rankAlternatives,normalizeWeights,utility} from "./comparison-engine.ts";
export type Gate={criterionId:string;op:"gte"|"lte";threshold:number};
export type Interval={alternativeId:string;criterionId:string;low:number;high:number};
export type Scenario={label:string;weights:Record<string,number>};
export function eligibility(spec:ComparisonBlock,gates:Gate[]){
 if(!Array.isArray(gates)||gates.length>32)throw new Error("Gate limit");
 const checked=gates.map(g=>{const i=spec.criteria.findIndex(c=>c.id===g.criterionId);if(i<0||!["gte","lte"].includes(g.op)||!Number.isFinite(g.threshold)||g.threshold<spec.criteria[i].min||g.threshold>spec.criteria[i].max)throw new Error("Invalid gate");return {...g,i};});
 return spec.alternatives.map(a=>{const failed:string[]=[],unknown:string[]=[];for(const g of checked){const v=a.observations[g.i].value;if(v===null)unknown.push(g.criterionId);else if(g.op==="gte"?v<g.threshold:v>g.threshold)failed.push(g.criterionId);}
 return {id:a.id,status:failed.length?"excluded" as const:unknown.length?"unknown" as const:"eligible" as const,failed,unknown};});
}
export function constrainedRanking(spec:ComparisonBlock,weights:unknown,gates:Gate[]){
 const checks=eligibility(spec,gates),allowed=new Set(checks.filter(c=>c.status==="eligible").map(c=>c.id));
 const ranking=rankAlternatives({...spec,alternatives:spec.alternatives.filter(a=>allowed.has(a.id))},weights);
 return {checks,...ranking};
}
export function paretoFront(spec:ComparisonBlock,criterionIds:string[],gates:Gate[]=[]){
 if(!Array.isArray(criterionIds)||!criterionIds.length||new Set(criterionIds).size!==criterionIds.length)throw new Error("Choose distinct criteria");
 const indices=criterionIds.map(id=>{const i=spec.criteria.findIndex(c=>c.id===id);if(i<0)throw new Error("Unknown criterion");return i;});
 const checks=eligibility(spec,gates),allowed=new Set(checks.filter(c=>c.status==="eligible").map(c=>c.id));
 const complete=spec.alternatives.filter(a=>allowed.has(a.id)&&indices.every(i=>a.observations[i].value!==null));
 const vectors=new Map(complete.map(a=>[a.id,indices.map(i=>utility(spec.criteria[i],a.observations[i].value!))]));
 const dominates=(a:number[],b:number[])=>a.every((v,i)=>v>=b[i])&&a.some((v,i)=>v>b[i]);
 return {front:complete.filter(a=>!complete.some(b=>a.id!==b.id&&dominates(vectors.get(b.id)!,vectors.get(a.id)!))).map(a=>a.id),dominated:complete.flatMap(a=>{const by=complete.filter(b=>a.id!==b.id&&dominates(vectors.get(b.id)!,vectors.get(a.id)!)).map(b=>b.id);return by.length?[{id:a.id,by}]:[];}),unassessed:spec.alternatives.filter(a=>!vectors.has(a.id)).map(a=>a.id)};
}
export function intervalScores(spec:ComparisonBlock,weights:unknown,intervals:Interval[]){
 if(!Array.isArray(intervals)||intervals.length>800)throw new Error("Interval limit");
 const lookup=new Map<string,Interval>();
 for(const r of intervals){const c=spec.criteria.find(c=>c.id===r.criterionId),a=spec.alternatives.find(a=>a.id===r.alternativeId),key=JSON.stringify([r.alternativeId,r.criterionId]);if(!c||!a||lookup.has(key)||!Number.isFinite(r.low)||!Number.isFinite(r.high)||r.low<c.min||r.high>c.max||r.low>r.high)throw new Error("Invalid interval");lookup.set(key,r);}
 const w=normalizeWeights(spec,weights);
 const rows=spec.alternatives.map(a=>{let low=0,high=0,complete=true;const missing:string[]=[];
 spec.criteria.forEach((c,i)=>{if(!w[i])return;const r=lookup.get(JSON.stringify([a.id,c.id])),v=a.observations[i].value;if(!r&&v===null){complete=false;missing.push(c.id);return;}const x=utility(c,r?r.low:v!),y=utility(c,r?r.high:v!);low+=100*w[i]*Math.min(x,y);high+=100*w[i]*Math.max(x,y);});
 return {id:a.id,low:complete?low:null,high:complete?high:null,missing};});
 const robustLeaders=rows.filter(a=>a.low!==null&&rows.every(b=>b.id===a.id||b.high!==null&&a.low!>b.high+1e-8)).map(a=>a.id);
 return {rows,robustLeaders};
}
export function compareScenarios(spec:ComparisonBlock,scenarios:Scenario[],gates:Gate[]=[]){
 if(!Array.isArray(scenarios)||!scenarios.length||scenarios.length>20||scenarios.some(s=>typeof s.label!=="string"||!s.label.trim()||s.label.length>120))throw new Error("Invalid scenarios");
 return scenarios.map(s=>({label:s.label,weights:s.weights,...constrainedRanking(spec,s.weights,gates)}));
}
export function tradeoffs(spec:ComparisonBlock,aId:string,bId:string){
 const a=spec.alternatives.find(a=>a.id===aId),b=spec.alternatives.find(a=>a.id===bId);if(!a||!b||a===b)throw new Error("Select distinct alternatives");
 return spec.criteria.map((c,i)=>{const x=a.observations[i].value,y=b.observations[i].value;return {id:c.id,label:c.label,a:x,b:y,utilityDelta:x===null||y===null?null:utility(c,x)-utility(c,y)};});
}
