import {calculate,normalizeInputs,type CalculatorBlock} from "./calculator-contract.ts";
export function bisectOutput(spec:CalculatorBlock,raw:unknown,variableId:string,outputId:string,target:number,tolerance=1e-8){
 const v=spec.variables.find(x=>x.id===variableId);
 if(!v||!spec.outputs.some(o=>o.id===outputId)||!Number.isFinite(target)||!Number.isFinite(tolerance)||tolerance<=0)throw new Error("Invalid root request");
 const base=normalizeInputs(spec,raw);
 function f(x:number){const y=calculate(spec,{...base,[variableId]:x}).outputs.find(o=>o.id===outputId)?.value;if(y===null||y===undefined)throw new Error("Undefined function");return y-target;}
 let a=v.min,b=v.max,fa=f(a),fb=f(b);
 if(Math.abs(fa)<=tolerance)return {root:a,residual:fa,iterations:0,converged:true};
 if(Math.abs(fb)<=tolerance)return {root:b,residual:fb,iterations:0,converged:true};
 if(Math.sign(fa)===Math.sign(fb))return {root:null,residual:null,iterations:0,converged:false};
 let m=a,fm=fa;
 for(let i=1;i<=100;i++){m=a+(b-a)/2;fm=f(m);if(Math.abs(fm)<=tolerance)return {root:m,residual:fm,iterations:i,converged:true};if(m===a||m===b)return {root:m,residual:fm,iterations:i,converged:false};if(Math.sign(fm)===Math.sign(fa)){a=m;fa=fm;}else{b=m;fb=fm;}}
 return {root:m,residual:fm,iterations:100,converged:false};
}
function vector(v:number[]){if(!Array.isArray(v)||!v.length||v.length>50||Array.from(v).some(x=>typeof x!=="number"||!Number.isFinite(x)||Math.abs(x)>1e12))throw new Error("Invalid vector");return v;}
function matrix(m:number[][]){if(!Array.isArray(m)||!m.length||m.length>50)throw new Error("Invalid matrix");const cols=vector(m[0]).length;for(const row of m)if(vector(row).length!==cols)throw new Error("Ragged matrix");return {rows:m.length,cols};}
export function dot(a:number[],b:number[]){vector(a);vector(b);if(a.length!==b.length)throw new Error("Dimension mismatch");return a.reduce((s,x,i)=>s+x*b[i],0);}
export function transpose(a:number[][]){const {cols}=matrix(a);return Array.from({length:cols},(_,i)=>a.map(row=>row[i]));}
export function multiplyMatrices(a:number[][],b:number[][]){const x=matrix(a),y=matrix(b);if(x.cols!==y.rows)throw new Error("Dimension mismatch");const t=transpose(b);return a.map(row=>t.map(col=>dot(row,col)));}
export function solveLinear(a:number[][],b:number[],epsilon=1e-12){
 const {rows:n,cols}=matrix(a);vector(b);if(n!==cols||b.length!==n||!Number.isFinite(epsilon)||epsilon<=0)throw new Error("Invalid system");
 const m=a.map((r,i)=>[...r,b[i]]),scale=Math.max(...a.flatMap(r=>r.map(Math.abs)));
 if(scale===0)return null;
 for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[p][k]))p=i;
 if(Math.abs(m[p][k])<=epsilon*scale)return null;
 [m[k],m[p]]=[m[p],m[k]];for(let i=k+1;i<n;i++){const f=m[i][k]/m[k][k];for(let j=k;j<=n;j++)m[i][j]-=f*m[k][j];}}
 const x=Array<number>(n).fill(0);for(let i=n-1;i>=0;i--){let s=m[i][n];for(let j=i+1;j<n;j++)s-=m[i][j]*x[j];x[i]=s/m[i][i];if(!Number.isFinite(x[i]))return null;}
 return {solution:x,residual:Math.max(...a.map((r,i)=>Math.abs(r.reduce((s,v,j)=>s+v*x[j],0)-b[i])))};
}
