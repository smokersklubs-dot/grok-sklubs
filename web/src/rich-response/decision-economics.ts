export type Risk={id:string;label:string;likelihood:number;impact:number};
export function riskMatrix(risks:Risk[]){
 if(!Array.isArray(risks)||risks.length>100||new Set(risks.map(r=>r.id)).size!==risks.length)throw new Error("Risk limit");
 const cells=Array.from({length:5},(_,i)=>Array.from({length:5},(_,j)=>({likelihood:i+1,impact:j+1,ids:[] as string[]})));
 const rows=risks.map(r=>{if(typeof r.id!=="string"||!r.id||r.id.length>64||typeof r.label!=="string"||!r.label.trim()||r.label.length>200||![r.likelihood,r.impact].every(x=>Number.isInteger(x)&&x>=1&&x<=5))throw new Error("Invalid risk");cells[r.likelihood-1][r.impact-1].ids.push(r.id);const score=r.likelihood*r.impact;return {...r,score,band:score>=15?"high":score>=6?"medium":"low"};});
 return {rows:rows.sort((a,b)=>b.score-a.score),cells};
}
export type CostInputs={purchase:number;annualOperating:number;annualBenefit:number;residual:number;years:number;discountRate:number};
export function ownershipEconomics(c:CostInputs){
 if(![c.purchase,c.annualOperating,c.annualBenefit,c.residual].every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1e12)||!Number.isInteger(c.years)||c.years<1||c.years>30||!Number.isFinite(c.discountRate)||c.discountRate<=-1||c.discountRate>1||c.discountRate<-.5)throw new Error("Invalid economic assumptions");
 let discountedCost=c.purchase,discountedBenefit=0;
 for(let y=1;y<=c.years;y++){const factor=(1+c.discountRate)**y;discountedCost+=c.annualOperating/factor;discountedBenefit+=c.annualBenefit/factor;}
 const residualPV=c.residual/(1+c.discountRate)**c.years;
 const totalCost=c.purchase+c.annualOperating*c.years-c.residual;
 const discountedTco=discountedCost-residualPV,netPresentValue=discountedBenefit-discountedTco,netBenefit=c.annualBenefit*c.years-totalCost;
 const grossCost=c.purchase+c.annualOperating*c.years;
 const annualNet=c.annualBenefit-c.annualOperating;
 return {totalCost,discountedTco,netBenefit,netPresentValue,roi:grossCost>0?100*netBenefit/grossCost:null,simplePaybackYears:annualNet>0?c.purchase/annualNet:null};
}
export type Evidence={source:string;value:number;unit:string;asOf:string};
export function compareEvidence(entries:Evidence[]){
 if(!Array.isArray(entries)||!entries.length||entries.length>50)throw new Error("Evidence limit");
 const units=new Set<string>(),sources=new Set<string>();
 for(const e of entries){if(typeof e.source!=="string"||!e.source.trim()||e.source.length>300||typeof e.unit!=="string"||!e.unit.trim()||e.unit.length>32||typeof e.value!=="number"||!Number.isFinite(e.value)||Math.abs(e.value)>1e12||typeof e.asOf!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(e.asOf))throw new Error("Invalid evidence");const date=new Date(e.asOf+"T00:00:00Z");if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==e.asOf)throw new Error("Invalid evidence date");units.add(e.unit);sources.add(e.source);}
 if(units.size!==1)throw new Error("Incomparable units");
 const min=Math.min(...entries.map(e=>e.value)),max=Math.max(...entries.map(e=>e.value));
 return {entries:[...entries].sort((a,b)=>b.asOf.localeCompare(a.asOf)),min,max,spread:max-min,distinctSourceLabels:sources.size,unit:entries[0].unit};
}
