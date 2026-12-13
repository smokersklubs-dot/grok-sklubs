export const advancedTypes=["histogram","heatmap","radar-chart","bubble-chart","treemap","waterfall","funnel","sankey","boxplot","candlestick","gauge","choropleth","network-chart"] as const;
export type AdvancedType=typeof advancedTypes[number];
export type Datum={label:string; values:number[]};
export type Edge={from:string;to:string;weight:number};
export type AdvancedBlock={[K in AdvancedType]:{type:K;title:string;data:Datum[];edges:Edge[]}}[AdvancedType];
const arities:Record<AdvancedType,number>={histogram:1,heatmap:3,"radar-chart":1,"bubble-chart":3,treemap:1,waterfall:1,funnel:1,sankey:0,boxplot:5,candlestick:4,gauge:3,choropleth:1,"network-chart":0};
export function parseAdvanced(o:Record<string,unknown>,str:(v:unknown)=>string):AdvancedBlock{
 const fail=():never=>{throw new Error("Invalid advanced chart");};
 const type=o.type as AdvancedType;
 const exact=(v:unknown,keys:string[]):Record<string,unknown>=>{
  if(!v||typeof v!=="object"||Array.isArray(v))return fail();
  const r=v as Record<string,unknown>;
  if(Object.keys(r).length!==keys.length||!keys.every(k=>Object.hasOwn(r,k)))return fail();return r;
 };
 exact(o,["type","title","data","edges"]);
 if(!advancedTypes.includes(type)||!Array.isArray(o.data)||!o.data.length||o.data.length>200||!Array.isArray(o.edges)||o.edges.length>400)return fail();
 const num=(v:unknown):number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e12?v:fail();
 const label=(v:unknown)=>{const s=str(v);if(!s||s.length>120)return fail();return s;};
 const data=Array.from(o.data,v=>{
  const r=exact(v,["label","values"]);
  if(!Array.isArray(r.values)||r.values.length!==arities[type])return fail();
  const values=Array.from(r.values,num);
  const [a,b,c,d,e]=values;
  if(["treemap","funnel","radar-chart","choropleth"].includes(type)&&a<0)return fail();
  if(type==="bubble-chart"&&c<0)return fail();
  if(type==="heatmap"&&(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>49||b>49))return fail();
  if(type==="boxplot"&&!(a<=b&&b<=c&&c<=d&&d<=e))return fail();
  if(type==="candlestick"&&!(c<=Math.min(a,b)&&d>=Math.max(a,b)))return fail(); // open close low high
  if(type==="gauge"&&!(b<c&&a>=b&&a<=c))return fail(); // value min max
  return {label:label(r.label),values};
 });
 const ids=new Set(data.map(d=>d.label));
 if(ids.size!==data.length)return fail();
 if(type==="gauge"&&data.length!==1)return fail();
 if(type==="radar-chart"&&(data.length<3||data.length>16))return fail();
 if(type==="funnel"&&data.some((d,i)=>i>0&&d.values[0]>data[i-1].values[0]))return fail();
 if(type==="treemap"&&!data.some(d=>d.values[0]>0))return fail();
 const graph=type==="sankey"||type==="network-chart";
 if(!graph&&o.edges.length)return fail();
 const edges=Array.from(o.edges,v=>{const r=exact(v,["from","to","weight"]);const from=label(r.from),to=label(r.to),weight=num(r.weight);if(!ids.has(from)||!ids.has(to)||from===to||weight<=0)return fail();return {from,to,weight};});
 if(type==="sankey"){
  const indegree=new Map(data.map(d=>[d.label,0]));for(const e of edges)indegree.set(e.to,indegree.get(e.to)!+1);
  const queue=data.filter(d=>indegree.get(d.label)===0).map(d=>d.label);let n=0;
  while(queue.length){const id=queue.pop()!;n++;for(const e of edges.filter(e=>e.from===id)){const k=indegree.get(e.to)!-1;indegree.set(e.to,k);if(k===0)queue.push(e.to);}}
  if(n!==data.length)return fail();
 }
 return {type,title:label(o.title),data,edges} as AdvancedBlock;
}
