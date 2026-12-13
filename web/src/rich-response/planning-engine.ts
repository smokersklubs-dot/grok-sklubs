import {day,dateFromDay,parsePlanning,topologicalTasks,type PlanningBlock,type PlanningTask} from "./planning-contract.ts";
const validate=(p:unknown)=>parsePlanning(p,v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
export function analyzePlanning(p:PlanningBlock,asOf:string){
 const today=day(asOf),map=new Map(p.tasks.map(t=>[t.id,t]));
 const tasks=p.tasks.map(t=>({id:t.id,label:t.label,overdue:t.status!=="done"&&day(t.end)<today,finishVariance:t.actualEnd===null?null:day(t.actualEnd)-day(t.end),startVariance:t.actualStart===null?null:day(t.actualStart)-day(t.start),conflicts:t.dependencies.filter(id=>{const d=map.get(id)!;return day(t.start)<day(d.end)+(d.milestone?0:1);})}));
 return {tasks,total:p.tasks.length,done:p.tasks.filter(t=>t.status==="done").length,blocked:p.tasks.filter(t=>t.status==="blocked").length,overdue:tasks.filter(t=>t.overdue).length,progress:p.tasks.reduce((s,t)=>s+t.progress,0)/p.tasks.length};
}
export function reschedule(p:PlanningBlock):PlanningBlock{
 const placed=new Map<string,PlanningTask>();
 for(const t of topologicalTasks(p.tasks)){
 const duration=day(t.end)-day(t.start),start=Math.max(day(t.start),...t.dependencies.map(id=>{const d=placed.get(id)!;return day(d.end)+(d.milestone?0:1);}));
 if((t.status==="done"||t.status==="doing"||t.actualStart!==null||t.progress>0)&&start!==day(t.start))throw new Error("Started task requires manual review");
 placed.set(t.id,{...t,start:dateFromDay(start),end:dateFromDay(start+duration)});
 }
 return validate({...p,tasks:p.tasks.map(t=>placed.get(t.id)!)});
}
export function monthGrid(year:number,month:number){
 if(!Number.isInteger(year)||year<1900||year>2200||!Number.isInteger(month)||month<1||month>12)throw new Error("Invalid month");
 const first=new Date(Date.UTC(year,month-1,1)),offset=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(year,month,0)).getUTCDate();
 return Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>{const n=i-offset+1;return n<1||n>days?null:year+"-"+String(month).padStart(2,"0")+"-"+String(n).padStart(2,"0");});
}
export type PlanningState={revision:number;plan:PlanningBlock;past:PlanningBlock[];future:PlanningBlock[]};
export type PlanningEdit={kind:"replace-task";task:PlanningTask}|{kind:"add-task";task:PlanningTask}|{kind:"remove-task";id:string}|{kind:"reschedule"}|{kind:"replace-schedule";plan:PlanningBlock};
export function createPlanningState(plan:PlanningBlock):PlanningState{return {revision:0,plan:validate(plan),past:[],future:[]};}
export function previewPlanning(state:PlanningState,expected:number,edits:PlanningEdit[]):PlanningBlock{
 if(expected!==state.revision)throw new Error("Revision conflict");
 if(!Array.isArray(edits)||!edits.length||edits.length>30)throw new Error("Edit limit");
 let p=state.plan;
 for(const e of edits){
 if(e.kind==="replace-task"){if(!p.tasks.some(t=>t.id===e.task.id))throw new Error("Unknown task");p={...p,tasks:p.tasks.map(t=>t.id===e.task.id?e.task:t)};}
 else if(e.kind==="add-task")p={...p,tasks:[...p.tasks,e.task]};
 else if(e.kind==="remove-task"){if(!p.tasks.some(t=>t.id===e.id))throw new Error("Unknown task");p={...p,tasks:p.tasks.filter(t=>t.id!==e.id)};}
 else if(e.kind==="reschedule")p=reschedule(validate(p));
 else if(e.kind==="replace-schedule"){const next=validate(e.plan);if(next.type!==p.type||next.title!==p.title||next.tasks.length!==p.tasks.length)throw new Error("Schedule identity changed");const byId=new Map(next.tasks.map(t=>[t.id,t]));p={...p,tasks:p.tasks.map(t=>{const n=byId.get(t.id);if(!n||JSON.stringify({...n,start:t.start,end:t.end})!==JSON.stringify(t))throw new Error("Only dates may change");if((t.status==="done"||t.status==="doing"||t.actualStart!==null||t.progress>0)&&(n.start!==t.start||n.end!==t.end))throw new Error("Started task is frozen");return n;})};}
 else throw new Error("Unknown edit");
 }
 return validate(p);
}
export function applyPlanning(state:PlanningState,expected:number,edits:PlanningEdit[]):PlanningState{return {revision:state.revision+1,plan:previewPlanning(state,expected,edits),past:[...state.past,state.plan].slice(-20),future:[]};}
export function historyPlanning(s:PlanningState,dir:"undo"|"redo"):PlanningState{
 const undo=dir==="undo",src=undo?s.past:s.future;if(!src.length)return s;
 return {revision:s.revision+1,plan:src[src.length-1],past:undo?src.slice(0,-1):[...s.past,s.plan].slice(-20),future:undo?[...s.future,s.plan].slice(-20):src.slice(0,-1)};
}
