import {useState} from "react";
import type {ChartBlock} from "./chart-contract";
const palette=["#2563eb","#059669","#d97706","#9333ea","#dc2626","#0891b2"];
export function ChartView({chart}:{chart:ChartBlock}){
 const [show,setShow]=useState(false);
 const p=chart.points, W=320,H=180,L=42,R=12,T=12,B=26;
 const lo=Math.min(0,...p.map(q=>q.value)),hi=Math.max(0,...p.map(q=>q.value));
 const y=(v:number)=>T+(hi-v)/(hi-lo||1)*(H-T-B);
 const xs=p.map((q,i)=>q.x??i), xmin=Math.min(...xs),xmax=Math.max(...xs);
 const x=(i:number)=>L+(xmax===xmin?.5:(xs[i]-xmin)/(xmax-xmin))*(W-L-R);
 const coords=p.map((q,i)=>[x(i),y(q.value)]);
 const path=coords.map(([a,b],i)=>(i?"L":"M")+a+" "+b).join(" ");
 const bw=(W-L-R)/p.length;
 let angle=0;
 const total=p.reduce((s,q)=>s+q.value,0);
 return <figure style={{margin:0,minWidth:0}}>
 <figcaption>{chart.title}</figcaption>
 <svg role="img" aria-label={chart.title} viewBox={`0 0 ${W} ${H}`} style={{width:"100%",maxHeight:320}}>
 {chart.type==="pie-chart"?p.map((q,i)=>{
 const start=angle; const sweep=q.value/total*360; angle+=sweep;
 return <circle key={i} cx="160" cy="90" r="61" fill="none" stroke={palette[i%palette.length]} strokeWidth="38" pathLength="360" strokeDasharray={`${sweep} ${360-sweep}`} strokeDashoffset={-start} transform="rotate(-90 160 90)"><title>{q.label}: {q.value}</title></circle>;
 }):<>
 <path d={`M${L} ${T} V${H-B} H${W-R} M${L} ${y(0)} H${W-R}`} fill="none" stroke="currentColor" opacity=".35"/>
 {chart.type!=="sparkline"&&<><text x="2" y={T+8} fontSize="9" fill="currentColor">{hi.toPrecision(3)}</text><text x="2" y={H-B} fontSize="9" fill="currentColor">{lo.toPrecision(3)}</text></>}
 {chart.type==="bar-chart"?p.map((q,i)=><rect key={i} x={L+i*bw+bw*.1} y={Math.min(y(0),y(q.value))} width={bw*.8} height={Math.abs(y(0)-y(q.value))} fill={palette[0]}><title>{q.label}: {q.value}</title></rect>):<>
 {chart.type==="area-chart"&&<path d={path+` L${x(p.length-1)} ${y(0)} L${x(0)} ${y(0)} Z`} fill={palette[0]} opacity=".18"/>}
 {chart.type!=="scatter-chart"&&<path d={path} fill="none" stroke={palette[0]} strokeWidth="2"/>}
 {coords.map(([a,b],i)=><circle key={i} cx={a} cy={b} r="3" fill={palette[0]}><title>{p[i].label}: {p[i].value}</title></circle>)}
 </>}
 </>}
 </svg>
 <button type="button" aria-expanded={show} onClick={()=>setShow(v=>!v)}>{show?"−":"+"} Data</button>
 {show&&<div style={{overflowX:"auto"}}><table><thead><tr><th scope="col">Label</th>{chart.type==="scatter-chart"&&<th scope="col">X</th>}<th scope="col">Value</th></tr></thead><tbody>{p.map((q,i)=><tr key={i}><td>{q.label}</td>{chart.type==="scatter-chart"&&<td>{q.x}</td>}<td>{q.value}</td></tr>)}</tbody></table></div>}
 </figure>;
}
