export const chartTypes = ["line-chart","bar-chart","area-chart","pie-chart","scatter-chart","sparkline"] as const;
export type ChartType = typeof chartTypes[number];
export type ChartPoint = {label:string; value:number; x?:number};
export type ChartBlock = {[K in ChartType]:{type:K; title:string; points:ChartPoint[]}}[ChartType];
export function parseChart(input:Record<string,unknown>, str:(v:unknown)=>string):ChartBlock {
 const fail=():never=>{throw new Error("Invalid chart");};
 const type=input.type as ChartType;
 if(!chartTypes.includes(type)||Object.keys(input).length!==3||!["type","title","points"].every(k=>Object.hasOwn(input,k))) return fail();
 if(!Array.isArray(input.points)||input.points.length<1||input.points.length>(type==="pie-chart"?20:200)) return fail();
 const points=Array.from(input.points,(raw:unknown):ChartPoint=>{
  if(!raw||typeof raw!=="object"||Array.isArray(raw)) return fail();
  const p=raw as Record<string,unknown>;
  const expected=type==="scatter-chart"?["label","value","x"]:["label","value"];
  if(Object.keys(p).length!==expected.length||!expected.every(k=>Object.hasOwn(p,k))) return fail();
  const value=p.value;
  if(typeof value!=="number"||!Number.isFinite(value)||Math.abs(value)>1e12||(type==="pie-chart"&&value<0)) return fail();
  const label=str(p.label);
  if(label.length>120) return fail();
  if(type==="scatter-chart"){
   if(typeof p.x!=="number"||!Number.isFinite(p.x)||Math.abs(p.x)>1e12) return fail();
   return {label,value,x:p.x};
  }
  return {label,value};
 });
 if(type==="pie-chart"&&!points.some(p=>p.value>0)) return fail();
 const title=str(input.title);
 if(title.length>200) return fail();
 return {type,title,points} as ChartBlock;
}
