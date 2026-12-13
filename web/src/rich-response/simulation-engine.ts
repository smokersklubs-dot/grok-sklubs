import {calculate,normalizeInputs,type CalculatorBlock} from "./calculator-contract.ts";
import {describeSample,histogramSample} from "./simulation-statistics.ts";
export type Distribution={id:string;kind:"uniform";min:number;max:number}|{id:string;kind:"triangular";min:number;mode:number;max:number};
export function seededRandom(seed:number){if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new Error("Invalid seed");let state=seed>>>0;return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};}
function output(spec:CalculatorBlock,inputs:unknown,id:string){const o=calculate(spec,inputs).outputs.find(o=>o.id===id);if(!o)throw new Error("Unknown output");return o.value;}
export function monteCarlo(spec:CalculatorBlock,raw:unknown,distributions:Distribution[],outputId:string,trials=1000,seed=42){
 if(!Number.isInteger(trials)||trials<1||trials>5000||!Array.isArray(distributions)||!distributions.length||distributions.length>12||new Set(distributions.map(d=>d.id)).size!==distributions.length)throw new Error("Simulation limit");
 if(!spec.outputs.some(o=>o.id===outputId))throw new Error("Unknown output");
 for(const d of distributions){const v=spec.variables.find(v=>v.id===d.id);if(!v||!["uniform","triangular"].includes(d.kind)||![d.min,d.max].every(Number.isFinite)||d.min< v.min||d.max>v.max||d.min>=d.max||d.kind==="triangular"&&(!Number.isFinite(d.mode)||d.mode<d.min||d.mode>d.max))throw new Error("Invalid distribution");}
 const random=seededRandom(seed),base=normalizeInputs(spec,raw),samples:number[]=[];let invalid=0;
 for(let i=0;i<trials;i++){const inputs={...base};for(const d of distributions){const u=random();let x=d.min+(d.max-d.min)*u;if(d.kind==="triangular"){const f=(d.mode-d.min)/(d.max-d.min);x=u<f?d.min+Math.sqrt(u*(d.max-d.min)*(d.mode-d.min)):d.max-Math.sqrt((1-u)*(d.max-d.min)*(d.max-d.mode));}inputs[d.id]=x;}const v=output(spec,inputs,outputId);if(v===null)invalid++;else samples.push(v);}
 return {seed,trials,invalid,valid:samples.length,summary:samples.length?describeSample(samples):null,histogram:samples.length?histogramSample(samples):[],samples};
}
export function sensitivity(spec:CalculatorBlock,raw:unknown,outputId:string){
 const inputs=normalizeInputs(spec,raw),baseline=output(spec,inputs,outputId);
 return {baseline,variables:spec.variables.map(v=>{const low=output(spec,{...inputs,[v.id]:v.min},outputId),high=output(spec,{...inputs,[v.id]:v.max},outputId);return {id:v.id,low,high,span:low===null||high===null?null:high-low};})};
}
export type Constraint={outputId:string;op:"gte"|"lte";value:number};
export function gridOptimize(spec:CalculatorBlock,raw:unknown,variableIds:string[],outputId:string,goal:"min"|"max",constraints:Constraint[],steps=9){
 if(!Array.isArray(variableIds)||!variableIds.length||variableIds.length>3||new Set(variableIds).size!==variableIds.length||!Number.isInteger(steps)||steps<2||steps>17||steps**variableIds.length>5000||!["min","max"].includes(goal)||!spec.outputs.some(o=>o.id===outputId)||!Array.isArray(constraints)||constraints.length>12||constraints.some(c=>!spec.outputs.some(o=>o.id===c.outputId)||!Number.isFinite(c.value)||!["gte","lte"].includes(c.op)))throw new Error("Invalid grid search");
 const vars=variableIds.map(id=>{const v=spec.variables.find(v=>v.id===id);if(!v)throw new Error("Unknown variable");return v;});
 const base=normalizeInputs(spec,raw);let evaluations=0,feasible=0,best:{inputs:Record<string,number>;value:number}|null=null;
 function visit(i:number,inputs:Record<string,number>){if(i<vars.length){const v=vars[i];for(let j=0;j<steps;j++)visit(i+1,{...inputs,[v.id]:v.min+(v.max-v.min)*j/(steps-1)});return;}
 evaluations++;const r=calculate(spec,inputs),map=new Map(r.outputs.map(o=>[o.id,o.value]));
 if(constraints.some(c=>{const n=map.get(c.outputId);return n===null||n===undefined||(c.op==="gte"?n<c.value:n>c.value);}))return;
 const value=map.get(outputId);if(value===null||value===undefined)return;feasible++;
 if(!best||(goal==="max"?value>best.value:value<best.value))best={inputs:{...inputs},value};
 }visit(0,base);
 return {best:best as {inputs:Record<string,number>;value:number}|null,evaluations,feasible,method:"bounded-grid-search"};
}
export function compareNamedScenarios(spec:CalculatorBlock,scenarios:{name:string;inputs:unknown}[]){if(!Array.isArray(scenarios)||scenarios.length>10||scenarios.some(s=>typeof s.name!=="string"||!s.name.trim()||s.name.length>120))throw new Error("Invalid scenarios");return scenarios.map(s=>({name:s.name,...calculate(spec,s.inputs)}));}
