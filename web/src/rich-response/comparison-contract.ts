export type Criterion={id:string;label:string;unit:string;direction:"higher"|"lower";min:number;max:number;weight:number};
export type Observation={value:number|null;source:string};
export type Alternative={id:string;label:string;observations:Observation[];pros:string[];cons:string[]};
export type ComparisonBlock={type:"comparison";title:string;description:string;criteria:Criterion[];alternatives:Alternative[]};
const invalid=():never=>{throw new Error("Invalid comparison");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
function arr(v:unknown,max:number,min=0){if(!Array.isArray(v)||v.length<min||v.length>max)return invalid();return Array.from(v) as unknown[];}
function number(v:unknown){if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e12)return invalid();return v;}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return invalid();return v;}
export function parseComparisonBlock(raw:unknown,str:(v:unknown)=>string):ComparisonBlock{
 const o=exact(raw,["type","title","description","criteria","alternatives"]);if(o.type!=="comparison")return invalid();
 const short=(v:unknown,max:number,min=0)=>{const s=str(v);if(s.length>max||s.trim().length<min)return invalid();return s;};
 const criteria=arr(o.criteria,16,1).map(v=>{const c=exact(v,["id","label","unit","direction","min","max","weight"]),min=number(c.min),max=number(c.max),weight=number(c.weight);if(min>=max||weight<0||weight>100||(c.direction!=="higher"&&c.direction!=="lower"))return invalid();return {id:id(c.id),label:short(c.label,120,1),unit:short(c.unit,32),direction:c.direction,min,max,weight} as Criterion;});
 if(new Set(criteria.map(c=>c.id)).size!==criteria.length||!criteria.some(c=>c.weight>0))return invalid();
 const alternatives=arr(o.alternatives,50,2).map(v=>{const a=exact(v,["id","label","observations","pros","cons"]);const observations=arr(a.observations,criteria.length,criteria.length).map((v,i)=>{const x=exact(v,["value","source"]),value=x.value===null?null:number(x.value);if(value!==null&&(value<criteria[i].min||value>criteria[i].max))return invalid();return {value,source:short(x.source,300)};});return {id:id(a.id),label:short(a.label,120,1),observations,pros:arr(a.pros,8).map(x=>short(x,300,1)),cons:arr(a.cons,8).map(x=>short(x,300,1))};});
 if(new Set(alternatives.map(a=>a.id)).size!==alternatives.length)return invalid();
 return {type:"comparison",title:short(o.title,200,1),description:short(o.description,2000),criteria,alternatives};
}
