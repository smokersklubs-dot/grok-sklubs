import {useMemo,useState} from "react";
import type {PlanningBlock} from "./planning-contract";
import {defaultWorkCalendar,proposeWorkSchedule,type WorkCalendar} from "./project-schedule";
import {projectDashboard,compareBaseline,exportPortfolio,type Resource} from "./project-analysis";
export function ProjectIntelligencePanel({plan,baseline,asOf,revision,onApply}:{plan:PlanningBlock;baseline:PlanningBlock;asOf:string;revision:number;onApply:(next:PlanningBlock,expected:number)=>void}){
 const [weekdays,setWeekdays]=useState(defaultWorkCalendar().weekdays),[holidays,setHolidays]=useState(""),[resources,setResources]=useState<Resource[]>([]),[proposal,setProposal]=useState<{plan:PlanningBlock;revision:number;signature:string}|null>(null),[error,setError]=useState("");
 const calendar:WorkCalendar=useMemo(()=>({weekdays,holidays:holidays.split(/[\s,;]+/).filter(Boolean)}),[weekdays,holidays]);
 const signature=JSON.stringify(calendar);
 const owners=[...new Set(plan.tasks.map(t=>t.owner).filter(x=>x.trim()))];
 const result=useMemo(()=>{try{return {data:projectDashboard(plan,asOf,calendar,resources),error:""};}catch{return {data:null,error:"Check the reference date and work calendar."};}},[plan,asOf,calendar,resources]);
 const delta=useMemo(()=>compareBaseline(baseline,plan),[baseline,plan]);
 const changed=delta.changes.filter(t=>t.startDelta||t.endDelta||t.progressDelta);
 function exportProject(){try{const blob=new Blob([exportPortfolio([{id:"project",plan,metadata:[]}])],{type:"application/json"}),url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="project.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setError("Export failed");}}
 function preview(){try{setProposal({plan:proposeWorkSchedule(plan,calendar),revision,signature});setError("");}catch{setProposal(null);setError("Cannot automatically reschedule a started or invalid project. Review manually.");}}
 return <details><summary>Project intelligence</summary><p>Calendar-day baseline; workday estimates assume one unit of resource capacity per active task. No automatic external scheduling.</p>
 <fieldset><legend>Working days</legend>{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((label,i)=><label key={i}><input type="checkbox" checked={weekdays.includes(i)} onChange={e=>{setWeekdays(old=>e.target.checked?[...old,i]:old.filter(d=>d!==i));setProposal(null);}}/>{label} </label>)}<label style={{display:"block"}}>Excluded dates (YYYY-MM-DD, separated by spaces)<textarea maxLength={5000} value={holidays} onChange={e=>{setHolidays(e.target.value);setProposal(null);}}/></label></fieldset>
 <details><summary>Resource capacity</summary>{owners.map(owner=><label key={owner} style={{display:"block"}}>{owner} <input type="number" min="1" max="100" step="1" value={resources.find(r=>r.owner===owner)?.capacity??1} onChange={e=>{const capacity=Number(e.target.value);if(Number.isInteger(capacity)&&capacity>=1&&capacity<=100)setResources(old=>[...old.filter(r=>r.owner!==owner),{owner,capacity}]);}}/></label>)}</details>
 {result.error&&<p role="alert">{result.error}</p>}
 {result.data&&<><dl><dt>Estimated finish (dependencies only)</dt><dd>{result.data.path.estimatedFinish}</dd><dt>Critical tasks</dt><dd>{result.data.path.tasks.filter(t=>t.critical).length}</dd><dt>Resource overload days by owner</dt><dd>{result.data.overload.length}</dd><dt>Risk flags</dt><dd>{result.data.risks.length} tasks</dd></dl>
 <details><summary>Critical path and slack</summary><div style={{overflowX:"auto"}}><table><thead><tr><th>Task</th><th>Earliest start</th><th>Earliest finish</th><th>Workday slack</th></tr></thead><tbody>{result.data.path.tasks.map(t=><tr key={t.id}><td>{t.label}{t.critical?" (critical)":""}</td><td>{t.earliestStart}</td><td>{t.earliestEnd}</td><td>{t.slack}</td></tr>)}</tbody></table></div></details>
 <details><summary>Resource overloads (first 100)</summary>{result.data.overload.slice(0,100).map(o=><p key={o.owner+":"+o.date}>{o.date} — {o.owner}: {o.tasks.length}/{o.capacity} tasks</p>)}</details>
 <details><summary>Risk review</summary>{result.data.risks.map(r=><p key={r.id}>{r.label}: {r.reasons.join(", ")}</p>)}</details></>}
 <details><summary>Initial baseline comparison</summary><p>Planned finish shift: {delta.finishDelta} calendar days. Added: {delta.added.length}. Removed: {delta.removed.length}.</p>{changed.map(t=><p key={t.id}>{t.label}: start {t.startDelta} days, finish {t.endDelta} days, progress {t.progressDelta} points</p>)}</details>
 <button type="button" onClick={preview}>Preview working-day schedule</button> <button type="button" onClick={exportProject}>Export project JSON</button>
 {proposal&&<section><p>Review proposed dates. Resource conflicts are not resolved automatically.</p>{proposal.plan.tasks.filter(t=>{const old=plan.tasks.find(p=>p.id===t.id);return old?.start!==t.start||old.end!==t.end;}).map(t=><p key={t.id}>{t.label}: {t.start} – {t.end}</p>)}<button type="button" disabled={proposal.revision!==revision||proposal.signature!==signature} onClick={()=>{onApply(proposal.plan,proposal.revision);setProposal(null);}}>Apply locally</button><button type="button" onClick={()=>setProposal(null)}>Cancel</button></section>}
 <p role="status">{error}</p></details>;
}
