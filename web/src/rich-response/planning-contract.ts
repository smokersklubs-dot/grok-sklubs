export type TaskStatus="todo"|"doing"|"done"|"blocked";
export type PlanningTask={id:string;label:string;owner:string;start:string;end:string;actualStart:string|null;actualEnd:string|null;progress:number;status:TaskStatus;milestone:boolean;dependencies:string[]};
type Spec={title:string;tasks:PlanningTask[]};
export type PlanningBlock=({type:"timeline"}&Spec)|({type:"calendar"}&Spec)|({type:"kanban"}&Spec);
export const DAY=86400000;
export function day(s:unknown):number{
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"1900-01-01"||s>"2200-12-31")throw new Error("Invalid date");
 const d=new Date(s+"T00:00:00Z");if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw new Error("Invalid date");return d.getTime()/DAY;
}
export function dateFromDay(d:number){if(!Number.isInteger(d))throw new Error("Invalid day");const s=new Date(d*DAY).toISOString().slice(0,10);day(s);return s;}
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid planning object");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid planning keys");return o;}
const statuses:TaskStatus[]=["todo","doing","done","blocked"];
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))throw new Error("Invalid task ID");return v;}
function date(v:unknown){day(v);return v as string;}
export function topologicalTasks(tasks:PlanningTask[]){
 const map=new Map(tasks.map(t=>[t.id,t])),degree=new Map(tasks.map(t=>[t.id,t.dependencies.length])),children=new Map(tasks.map(t=>[t.id,[] as string[]]));
 for(const t of tasks)for(const d of t.dependencies){if(!map.has(d)||d===t.id)throw new Error("Invalid dependency");children.get(d)!.push(t.id);}
 const q=tasks.filter(t=>!degree.get(t.id)).map(t=>t.id),out:PlanningTask[]=[];
 while(q.length){const k=q.shift()!;out.push(map.get(k)!);for(const c of children.get(k)!){const n=degree.get(c)!-1;degree.set(c,n);if(!n)q.push(c);}}
 if(out.length!==tasks.length)throw new Error("Dependency cycle");return out;
}
export function parsePlanning(raw:unknown,str:(v:unknown)=>string):PlanningBlock{
 const o=obj(raw,["type","title","tasks"]);if(o.type!=="timeline"&&o.type!=="calendar"&&o.type!=="kanban")throw new Error("Invalid planning type");
 if(!Array.isArray(o.tasks)||!o.tasks.length||o.tasks.length>250)throw new Error("Task limit");
 const short=(v:unknown,max:number)=>{const s=str(v);if(s.length>max)throw new Error("Text limit");return s;};
 const tasks=Array.from(o.tasks,v=>{const t=obj(v,["id","label","owner","start","end","actualStart","actualEnd","progress","status","milestone","dependencies"]);
 const start=date(t.start),end=date(t.end),actualStart=t.actualStart===null?null:date(t.actualStart),actualEnd=t.actualEnd===null?null:date(t.actualEnd);
 if(day(end)<day(start)||actualEnd!==null&&(actualStart===null||day(actualEnd)<day(actualStart))||typeof t.milestone!=="boolean"||t.milestone&&start!==end||typeof t.progress!=="number"||!Number.isInteger(t.progress)||t.progress<0||t.progress>100||!statuses.includes(t.status as TaskStatus)||t.status==="done"&&t.progress!==100||t.progress===100&&t.status!=="done"||!Array.isArray(t.dependencies)||t.dependencies.length>20)throw new Error("Invalid task");
 const dependencies=Array.from(t.dependencies,id);if(new Set(dependencies).size!==dependencies.length)throw new Error("Duplicate dependency");
 return {id:id(t.id),label:short(t.label,160),owner:short(t.owner,80),start,end,actualStart,actualEnd,progress:t.progress,status:t.status as TaskStatus,milestone:t.milestone,dependencies};});
 if(new Set(tasks.map(t=>t.id)).size!==tasks.length)throw new Error("Duplicate tasks");
 topologicalTasks(tasks);
 const bounds=tasks.flatMap(t=>[t.start,t.end,...(t.actualStart?[t.actualStart]:[]),...(t.actualEnd?[t.actualEnd]:[])]).map(day);
 if(Math.max(...bounds)-Math.min(...bounds)>3650)throw new Error("Planning span limit");
 return {type:o.type,title:short(o.title,200),tasks};
}
