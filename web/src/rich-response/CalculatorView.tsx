import {SimulationPanel} from "./SimulationPanel";
import {useMemo,useState} from "react";
import {calculate,sweepValues,type CalculatorBlock} from "./calculator-contract";
import {describeExpr} from "./calculator-math";
import {toCsv} from "./advanced-math";
export function CalculatorView({spec}:{spec:CalculatorBlock}){return <Session key={JSON.stringify(spec)} spec={spec}/>;}
function Session({spec}:{spec:CalculatorBlock}){
 const [inputs,setInputs]=useState<Record<string,number>>(()=>Object.fromEntries(spec.variables.map(v=>[v.id,v.initial])));
 const [scenarios,setScenarios]=useState<{name:string;inputs:Record<string,number>}[]>([]);
 const [selected,setSelected]=useState(spec.outputs[0].id);
 const result=calculate(spec,inputs);
 const sweep=useMemo(()=>sweepValues(spec,inputs),[spec,inputs]);
 const output=spec.outputs.find(o=>o.id===selected)??spec.outputs[0];
 const points=sweep.map(p=>({x:p.x,y:p.outputs.find(o=>o.id===output.id)?.value??null}));
 const valid=points.flatMap(p=>p.y===null?[]:[p.y]);
 const low=valid.length?Math.min(...valid):0,high=valid.length?Math.max(...valid):1;
 const path=points.reduce((s,p,i)=>p.y===null?s:s+(i===0||points[i-1].y===null?" M":" L")+(35+i/Math.max(1,points.length-1)*300)+" "+(145-(p.y-low)/(high-low||1)*120),"");
 const format=(value:number|null,digits:number)=>value===null?"—":value.toLocaleString(undefined,{maximumFractionDigits:digits});
 function exportResults(){
 const rows:(string|number)[][]=[["Scenario","Variable or result","Value","Unit"]];
 for(const item of [{name:"Current",inputs},...scenarios]){
 const r=calculate(spec,item.inputs);
 for(const v of spec.variables)rows.push([item.name,v.label,r.inputs[v.id],v.unit]);
 for(const o of r.outputs)rows.push([item.name,o.label,o.value??"Unavailable",o.unit]);
 }
 const url=URL.createObjectURL(new Blob([toCsv(rows)],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="calculator-results.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <section style={{minWidth:0}}><h3>{spec.title}</h3><p>{spec.description}</p>
 {spec.variables.map(v=><div key={v.id} style={{display:"grid",gap:4,marginBottom:12}}><label>{v.label} ({v.unit}) <output>{format(inputs[v.id],8)}</output><input aria-label={v.label} type="range" min={v.min} max={v.max} step={v.step} value={inputs[v.id]} onChange={e=>setInputs(old=>({...old,[v.id]:Number(e.target.value)}))}/></label></div>)}
 <dl>{result.outputs.map(o=><div key={o.id}><dt>{o.label}</dt><dd><strong>{format(o.value,o.digits)} {o.value===null?"":o.unit}</strong>{o.value===null&&<span> Undefined or outside supported range</span>}</dd></div>)}</dl>
 {points.length>0&&<div><label>Output <select value={selected} onChange={e=>setSelected(e.target.value)}>{spec.outputs.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label><svg viewBox="0 0 360 180" role="img" aria-label={output.label+" sensitivity chart"} style={{width:"100%",maxHeight:280}}><path d="M35 10V145H335" fill="none" stroke="currentColor"/><path d={path} fill="none" stroke="#528ad1" strokeWidth="2"/><text x="0" y="12" fontSize="10" fill="currentColor">{format(high,3)}</text><text x="0" y="145" fontSize="10" fill="currentColor">{format(low,3)}</text><text x="35" y="162" fontSize="10" fill="currentColor">{format(points[0].x,3)}</text><text x="335" y="162" textAnchor="end" fontSize="10" fill="currentColor">{format(points[points.length-1].x,3)}</text></svg><p>{spec.variables.find(v=>v.id===spec.sweep)?.label} → {output.label} ({output.unit})</p><details><summary>Chart data</summary><table><thead><tr><th>Input</th><th>Output</th></tr></thead><tbody>{points.map((p,i)=><tr key={i}><td>{format(p.x,6)}</td><td>{format(p.y,output.digits)}</td></tr>)}</tbody></table></details></div>}
 <div style={{display:"flex",flexWrap:"wrap",gap:8}}><button type="button" onClick={()=>setInputs(Object.fromEntries(spec.variables.map(v=>[v.id,v.initial])))}>Reset inputs</button><button type="button" disabled={scenarios.length>=5} onClick={()=>setScenarios(s=>[...s,{name:"Scenario "+(s.length+1),inputs:{...inputs}}])}>Save scenario</button><button type="button" onClick={exportResults}>Export CSV</button></div>
 {scenarios.length>0&&<div style={{overflowX:"auto"}}><table><thead><tr><th>Result</th><th>Current</th>{scenarios.map(s=><th key={s.name}>{s.name}</th>)}</tr></thead><tbody>{spec.outputs.map(o=><tr key={o.id}><th>{o.label}</th><td>{format(result.outputs.find(x=>x.id===o.id)?.value??null,o.digits)}</td>{scenarios.map(s=><td key={s.name}>{format(calculate(spec,s.inputs).outputs.find(x=>x.id===o.id)?.value??null,o.digits)}</td>)}</tr>)}</tbody></table><button type="button" onClick={()=>setScenarios([])}>Clear scenarios</button></div>}
 {spec.type==="simulator"&&<SimulationPanel spec={spec} inputs={inputs}/>}
 <details><summary>Calculation formulas</summary>{spec.outputs.map(o=><p key={o.id}>{o.label}: <code>{describeExpr(o.formula)}</code></p>)}<p>Trigonometric angles are in radians. Results are approximate floating-point values.</p></details></section>;
}
