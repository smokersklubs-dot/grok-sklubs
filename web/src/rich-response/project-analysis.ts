import {day,dateFromDay,parsePlanning,type PlanningBlock} from "./planning-contract.ts";
import {validateCalendar,criticalPath,type WorkCalendar} from "./project-schedule.ts";
import {analyzePlanning} from "./planning-engine.ts";
export type Resource={owner:string;capacity:number};
export function resourceConflicts(plan:PlanningBlock,calendar:WorkCalendar,resources:Resource[]=[]){
 if(!Array.isArray(resources)||resources.length>250||new Set(resources.map(r=>r.owner)).size!==resources.length||resources.some(r=>typeof r.owner!=="string"||!r.owner.trim()||!Number.isInteger(r.capacity)||r.capacity<1||r.capacity>100))throw new Error("Invalid resource capacity");
 const work=validateCalendar(calendar),capacity=new Map(resources.map(r=>[r.owner,r.capacity])),loads=new Map<string,Map<number,string[]>>();
 for(const t of plan.tasks){if(!t.owner.trim()||t.milestone||t.status==="done")continue;const load=loads.get(t.owner)??new Map<number,string[]>();for(let d=day(t.start);d<=day(t.end);d++){if(!work(d))continue;const ids=load.get(d)??[];ids.push(t.id);load.set(d,ids);}loads.set(t.owner,load);}
 const result:{owner:string;date:string;capacity:number;tasks:string[]}[]=[];
 for(const [owner,days] of loads)for(const [d,ids] of days)if(ids.length>(capacity.get(owner)??1))result.push({owner,date:dateFromDay(d),capacity:capacity.get(owner)??1,tasks:ids});
 return result.sort((a,b)=>a.date.localeCompare(b.date)||a.owner.localeCompare(b.owner));
}
export function compareBaseline(baseline:PlanningBlock,current:PlanningBlock){
 const before=new Map(baseline.tasks.map(t=>[t.id,t])),after=new Set(current.tasks.map(t=>t.id));
 return {added:current.tasks.filter(t=>!before.has(t.id)).map(t=>t.id),removed:baseline.tasks.filter(t=>!after.has(t.id)).map(t=>t.id),changes:current.tasks.flatMap(t=>{const b=before.get(t.id);if(!b)return [];return [{id:t.id,label:t.label,startDelta:day(t.start)-day(b.start),endDelta:day(t.end)-day(b.end),progressDelta:t.progress-b.progress}];}),finishDelta:Math.max(...current.tasks.map(t=>day(t.end)))-Math.max(...baseline.tasks.map(t=>day(t.end)))};
}
export function projectDashboard(plan:PlanningBlock,asOf:string,calendar:WorkCalendar,resources:Resource[]=[]){
 const report=analyzePlanning(plan,asOf),path=criticalPath(plan,calendar),overload=resourceConflicts(plan,calendar,resources);
 const critical=new Set(path.tasks.filter(t=>t.critical).map(t=>t.id)),overloaded=new Set(overload.flatMap(o=>o.tasks));
 const risks=plan.tasks.flatMap(t=>{const r=report.tasks.find(r=>r.id===t.id)!;const reasons:string[]=[];if(t.status==="blocked")reasons.push("blocked");if(r.overdue)reasons.push("overdue");if(r.conflicts.length)reasons.push("dependency-conflict");if(critical.has(t.id)&&t.status!=="done")reasons.push("critical-path");if(overloaded.has(t.id))reasons.push("resource-overlap");return reasons.length?[{id:t.id,label:t.label,reasons}]:[];});
 return {report,path,overload,risks};
}
export type Priority="low"|"normal"|"high"|"urgent";
export type TaskMeta={taskId:string;parentId:string|null;priority:Priority};
export type ProjectRecord={id:string;plan:PlanningBlock;metadata:TaskMeta[]};
export function parsePortfolio(raw:unknown):ProjectRecord[]{
 if(!Array.isArray(raw)||!raw.length||raw.length>20)throw new Error("Invalid portfolio");
 const seen=new Set<string>();let tasks=0;
 return Array.from(raw,v=>{
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==3||!["id","plan","metadata"].every(k=>Object.hasOwn(v,k)))throw new Error("Invalid project");
 const {id,plan,metadata}=v as Record<string,unknown>;
 if(typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(id)||seen.has(id))throw new Error("Invalid project ID");seen.add(id);
 const p=parsePlanning(plan,x=>{if(typeof x!=="string")throw new Error("Invalid text");return x;});tasks+=p.tasks.length;if(tasks>1000)throw new Error("Portfolio task limit");
 const ids=new Set(p.tasks.map(t=>t.id)),metaIds=new Set<string>();
 if(!Array.isArray(metadata)||metadata.length>p.tasks.length)throw new Error("Invalid metadata");
 const meta=Array.from(metadata,m=>{if(!m||typeof m!=="object"||Array.isArray(m)||Object.keys(m).length!==3||!["taskId","parentId","priority"].every(k=>Object.hasOwn(m,k)))throw new Error("Invalid metadata");
 const {taskId,parentId,priority}=m;if(typeof taskId!=="string"||!ids.has(taskId)||metaIds.has(taskId)||parentId!==null&&(typeof parentId!=="string"||!ids.has(parentId)||parentId===taskId)||!["low","normal","high","urgent"].includes(priority))throw new Error("Invalid task metadata");metaIds.add(taskId);return {taskId,parentId,priority} as TaskMeta;});
 const parents=new Map(meta.map(m=>[m.taskId,m.parentId]));
 for(const m of meta){const path=new Set([m.taskId]);let cursor=m.parentId;while(cursor!==null){if(path.has(cursor))throw new Error("Subtask cycle");path.add(cursor);cursor=parents.get(cursor)??null;}}
 return {id,plan:p,metadata:meta};
 });
}
export function exportPortfolio(projects:ProjectRecord[]){return JSON.stringify({version:1,projects:parsePortfolio(projects)},null,2);}
export function importPortfolio(json:string){if(typeof json!=="string"||json.length>2000000)throw new Error("Import limit");const x=JSON.parse(json);if(!x||x.version!==1||Object.keys(x).length!==2||!Object.hasOwn(x,"projects"))throw new Error("Invalid portfolio version");return parsePortfolio(x.projects);}
