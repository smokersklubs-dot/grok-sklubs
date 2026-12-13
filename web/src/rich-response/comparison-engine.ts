import type {ComparisonBlock,Criterion} from "./comparison-contract.ts";
export function utility(c:Criterion,v:number){const x=(v-c.min)/(c.max-c.min);return c.direction==="higher"?x:1-x;}
export function normalizeWeights(spec:ComparisonBlock,raw:unknown){
 const o=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
 const weights=spec.criteria.map(c=>{const w=Object.hasOwn(o,c.id)?o[c.id]:c.weight;if(typeof w!=="number"||!Number.isFinite(w)||w<0||w>100)throw new Error("Invalid weight");return w;});
 const sum=weights.reduce((a,b)=>a+b,0);if(!sum)throw new Error("At least one positive weight required");
 return weights.map(w=>w/sum);
}
export function rankAlternatives(spec:ComparisonBlock,raw:unknown={}){
 const weights=normalizeWeights(spec,raw);
 const rows=spec.alternatives.map(a=>{
 const contributions=a.observations.map((o,i)=>({criterionId:spec.criteria[i].id,value:o.value,normalizedWeight:weights[i],contribution:o.value===null?null:100*weights[i]*utility(spec.criteria[i],o.value)}));
 const missing=contributions.filter(c=>c.value===null&&c.normalizedWeight>0).map(c=>c.criterionId);
 const coverage=100*contributions.filter(c=>c.value!==null).reduce((s,c)=>s+c.normalizedWeight,0);
 const score=missing.length?null:contributions.reduce((s,c)=>s+(c.contribution??0),0);
 return {id:a.id,label:a.label,score,coverage,missing,contributions,rank:null as number|null};
 });
 rows.sort((a,b)=>a.score===null?(b.score===null?0:1):b.score===null?-1:b.score-a.score);
 let previous:number|null=null,rank=0;
 rows.forEach((r,i)=>{if(r.score===null)return;if(previous===null||Math.abs(r.score-previous)>1e-8){rank=i+1;previous=r.score;}r.rank=rank;});
 return {rows,weights,leaders:rows.filter(r=>r.rank===1).map(r=>r.id)};
}
export function sensitivity(spec:ComparisonBlock,raw:Record<string,number>,criterionId:string){
 const i=spec.criteria.findIndex(c=>c.id===criterionId);if(i<0)throw new Error("Unknown criterion");
 return Array.from({length:21},(_,j)=>{const weight=j*5;const changed={...raw,[criterionId]:weight};try{const r=rankAlternatives(spec,changed);return {weight,leaders:r.leaders,scores:r.rows.map(x=>({id:x.id,score:x.score}))};}catch{return {weight,leaders:[],scores:[]};}});
}
// Explicit ratio of a normalized quality index to price; only valid for a shared positive price unit.
// The quality index excludes price and is not an absolute physical measure.
export function valueForMoney(spec:ComparisonBlock,raw:Record<string,number>,priceId:string){
 const priceIndex=spec.criteria.findIndex(c=>c.id===priceId&&c.direction==="lower");if(priceIndex<0)throw new Error("Unknown cost criterion");
 const w=normalizeWeights(spec,{...raw,[priceId]:0});
 return spec.alternatives.map(a=>{const price=a.observations[priceIndex].value;const complete=a.observations.every((o,i)=>!w[i]||o.value!==null);
 const quality=complete?a.observations.reduce((s,o,i)=>s+(o.value===null?0:w[i]*utility(spec.criteria[i],o.value)*100),0):null;
 return {id:a.id,label:a.label,price,quality,ratio:price!==null&&price>0&&quality!==null?quality/price:null};});
}
