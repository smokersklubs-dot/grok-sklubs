import {useState} from "react";
import type {CalculatorBlock} from "./calculator-contract";
import {monteCarlo,sensitivity,type Distribution} from "./simulation-engine";
import {toCsv} from "./advanced-math";
export function SimulationPanel({spec,inputs}:{spec:CalculatorBlock;inputs:Record<string,number>}){
 const [variable,setVariable]=useState(spec.variables[0].id),[output,setOutput]=useState(spec.outputs[0].id),[trials,setTrials]=useState(1000),[seed,setSeed]=useState(42),[kind,setKind]=useState<"uniform"|"triangular">("uniform");
 const [run,setRun]=useState<{result:ReturnType<typeof monteCarlo>;signature:string;sensitivity:ReturnType<typeof sensitivity>;variable:string;output:string;distribution:Distribution}|null>(null),[error,setError]=useState("");
 const v=spec.variables.find(v=>v.id===variable)??spec.variables[0];
 const signature=JSON.stringify({inputs,variable,output,trials,seed,kind});
 function execute(){
  try{
   const distribution:Distribution=kind==="uniform"?{id:v.id,kind,min:v.min,max:v.max}:{id:v.id,kind,min:v.min,max:v.max,mode:inputs[v.id]??v.initial};
   setRun({result:monteCarlo(spec,inputs,[distribution],output,trials,seed),signature,sensitivity:sensitivity(spec,inputs,output),variable:v.id,output,distribution});setError("");
  }catch{setError("Simulation could not be calculated");setRun(null);}
 }
 function download(){if(!run)return;const csv=toCsv([["Output",run.output],["Variable",run.variable],["Distribution",JSON.stringify(run.distribution)],["Seed",run.result.seed],["Trials",run.result.trials],["Invalid",run.result.invalid],["Sample"],...run.result.samples.map(n=>[n])]);const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="simulation.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const format=(n:number|null)=>n===null?"—":n.toLocaleString(undefined,{maximumFractionDigits:4});
 return <details><summary>Advanced simulation</summary>
 <p>One variable is sampled across its declared bounds; other inputs stay fixed. Results depend on assumptions and are not forecasts. Continuous sampling is not appropriate for integer-only variables.</p>
 <label>Variable <select value={variable} onChange={e=>setVariable(e.target.value)}>{spec.variables.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
 <label>Output <select value={output} onChange={e=>setOutput(e.target.value)}>{spec.outputs.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
 <label>Distribution <select value={kind} onChange={e=>setKind(e.target.value as "uniform"|"triangular")}><option value="uniform">Uniform</option><option value="triangular">Triangular (mode = current input)</option></select></label>
 <p>Range: {v.min} – {v.max} {v.unit}</p>
 <label>Trials <select value={trials} onChange={e=>setTrials(Number(e.target.value))}>{[100,500,1000,2500,5000].map(n=><option key={n}>{n}</option>)}</select></label>
 <label>Seed <input type="number" min="0" max="4294967295" step="1" value={seed} onChange={e=>setSeed(Number(e.target.value))}/></label>
 <button type="button" onClick={execute}>Run simulation</button><p role="status">{error}</p>
 {run&&<section><p>{run.result.valid} valid / {run.result.trials}; {run.result.invalid} invalid.</p>{run.signature!==signature&&<p>Inputs changed: rerun to update these results.</p>}
 {run.result.summary&&<><dl>{([["Mean",run.result.summary.mean],["P05",run.result.summary.p05],["Median",run.result.summary.median],["P95",run.result.summary.p95]] as [string,number][]).map(([label,n])=><div key={label}><dt>{label}</dt><dd>{format(n)}</dd></div>)}</dl><div role="img" aria-label="Sample distribution" style={{display:"flex",alignItems:"end",height:120,gap:2}}>{run.result.histogram.map((b,i)=><div key={i} title={b.from+" – "+b.to+": "+b.count} style={{flex:1,height:(100*b.count/Math.max(1,...run.result.histogram.map(x=>x.count)))+"%",background:"#528ad1"}}/>)}</div><details><summary>Histogram data</summary><table><thead><tr><th>From</th><th>To</th><th>Count</th></tr></thead><tbody>{run.result.histogram.map((b,i)=><tr key={i}><td>{format(b.from)}</td><td>{format(b.to)}</td><td>{b.count}</td></tr>)}</tbody></table></details></>}
 <details><summary>One-at-a-time sensitivity</summary><table><thead><tr><th>Variable</th><th>Low input result</th><th>High input result</th></tr></thead><tbody>{run.sensitivity.variables.map(r=><tr key={r.id}><td>{r.id}</td><td>{format(r.low)}</td><td>{format(r.high)}</td></tr>)}</tbody></table></details>
 <button type="button" onClick={download}>Export simulation CSV</button></section>}</details>;
}
