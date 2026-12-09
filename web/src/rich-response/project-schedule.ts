import {day,dateFromDay,topologicalTasks,parsePlanning,type PlanningBlock} from "./planning-contract.ts";
export type WorkCalendar={weekdays:number[];holidays:string[]};
export const defaultWorkCalendar=():WorkCalendar=>({weekdays:[1,2,3,4,5],holidays:[]});
export function validateCalendar(c:WorkCalendar){
 if(!c||!Array.isArray(c.weekdays)||!c.weekdays.length||c.weekdays.length>7||new Set(c.weekdays).size!==c.weekdays.length||c.weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)||!Array.isArray(c.holidays)||c.holidays.length>366)throw new Error("Invalid work calendar");
 const holidays=new Set(c.holidays.map(day)),weekdays=new Set(c.weekdays);
 return (d:number)=>weekdays.has(((d+4)%7+7)%7)&&!holidays.has(d);
}
export function criticalPath(plan:PlanningBlock,calendar:WorkCalendar){
 const work=validateCalendar(calendar),ordered=topologicalTasks(plan.tasks);
 const origin=Math.min(...ordered.map(t=>day(t.start))),maxEnd=Math.max(...ordered.map(t=>day(t.end)));
 const dates:number[]=[];let d=origin;
 // Extend lazily; cap search to prevent runaway schedules.
 function ensure(index:number){while(dates.length<=index){if(d-origin>15000)throw new Error("Schedule horizon exceeded");if(work(d))dates.push(d);d++;}}
 function indexAtOrAfter(n:number){while(!dates.length||dates[dates.length-1]<n)ensure(dates.length);return dates.findIndex(x=>x>=n);}
 function duration(start:string,end:string,milestone:boolean){if(milestone)return 0;let count=0;for(let i=day(start);i<=day(end);i++)if(work(i))count++;return Math.max(1,count);}
 const es=new Map<string,number>(),ef=new Map<string,number>(),dur=new Map<string,number>();
 const successors=new Map(ordered.map(t=>[t.id,[] as string[]]));
 for(const t of ordered){for(const dep of t.dependencies)successors.get(dep)!.push(t.id);const start=Math.max(indexAtOrAfter(day(t.start)),0,...t.dependencies.map(dep=>ef.get(dep)!));const n=duration(t.start,t.end,t.milestone);es.set(t.id,start);ef.set(t.id,start+n);dur.set(t.id,n);}
 const finish=Math.max(...ef.values()),ls=new Map<string,number>(),lf=new Map<string,number>();
 for(const t of [...ordered].reverse()){const next=successors.get(t.id)!;const end=next.length?Math.min(...next.map(id=>ls.get(id)!)):finish;lf.set(t.id,end);ls.set(t.id,end-dur.get(t.id)!);}
 function dateAt(index:number){ensure(index);return dateFromDay(dates[index]);}
 const tasks=ordered.map(t=>{const start=es.get(t.id)!,end=ef.get(t.id)!,n=dur.get(t.id)!,slack=ls.get(t.id)!-start;return {id:t.id,label:t.label,earliestStart:dateAt(start),earliestEnd:dateAt(n?end-1:start),duration:n,slack,critical:slack===0};});
 return {tasks,estimatedFinish:tasks.reduce((max,t)=>t.earliestEnd>max?t.earliestEnd:max,tasks[0].earliestEnd),workdayHorizon:finish,calendarEnd:dateFromDay(maxEnd)};
}
export function proposeWorkSchedule(plan:PlanningBlock,calendar:WorkCalendar):PlanningBlock{
 const report=criticalPath(plan,calendar),map=new Map(report.tasks.map(t=>[t.id,t]));
 if(plan.tasks.some(t=>t.status==="done"||t.status==="doing"||t.actualStart!==null||t.progress>0))throw new Error("Started tasks require manual schedule review");
 return parsePlanning({...plan,tasks:plan.tasks.map(t=>({...t,start:map.get(t.id)!.earliestStart,end:map.get(t.id)!.earliestEnd}))},v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
}
