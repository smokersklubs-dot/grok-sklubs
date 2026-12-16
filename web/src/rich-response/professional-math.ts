import type {Edge} from "./advanced-chart.ts";
export function layoutSankey(ids:string[],edges:Edge[],width=340,height=220){
 if(!ids.length||new Set(ids).size!==ids.length||ids.length>200||edges.length>400)throw new Error("Invalid graph");
 const depth=new Map(ids.map(id=>[id,0])),indegree=new Map(ids.map(id=>[id,0]));
 for(const e of edges){if(!depth.has(e.from)||!depth.has(e.to)||!Number.isFinite(e.weight)||e.weight<=0)throw new Error("Invalid edge");indegree.set(e.to,indegree.get(e.to)!+1);}
 const queue=ids.filter(id=>!indegree.get(id));let seen=0;
 while(queue.length){const id=queue.shift()!;seen++;for(const e of edges.filter(e=>e.from===id)){depth.set(e.to,Math.max(depth.get(e.to)!,depth.get(id)!+1));const n=indegree.get(e.to)!-1;indegree.set(e.to,n);if(!n)queue.push(e.to);}}
 if(seen!==ids.length)throw new Error("Cycle");
 const levels=Array.from({length:Math.max(...depth.values())+1},(_,i)=>ids.filter(id=>depth.get(id)===i));
 const incoming=(id:string)=>edges.filter(e=>e.to===id).reduce((s,e)=>s+e.weight,0);
 const outgoing=(id:string)=>edges.filter(e=>e.from===id).reduce((s,e)=>s+e.weight,0);
 const mass=(id:string)=>Math.max(incoming(id),outgoing(id));
 const density=Math.max(...levels.map(l=>l.length));
 const floor=Math.min(1,(height-20)/(4*density));
 const gap=Math.min(8,(height-20)/(4*density));
 const scale=Math.min(...levels.map(l=>(height-20-gap*(l.length-1)-floor*l.length)/Math.max(1,l.reduce((s,id)=>s+mass(id),0))));
 const nodes=levels.flatMap((l,i)=>{let y=10;return l.map(id=>{const h=floor+mass(id)*scale;const node={id,x:10+i*(width-32)/Math.max(1,levels.length-1),y,h,w:12};y+=h+gap;return node;});});
 const map=new Map(nodes.map(n=>[n.id,n])),fromOffset=new Map(ids.map(id=>[id,0])),toOffset=new Map(ids.map(id=>[id,0]));
 const links=edges.map(e=>{const a=map.get(e.from)!,b=map.get(e.to)!,w=e.weight*scale;const y1=a.y+floor/2+fromOffset.get(e.from)!+w/2,y2=b.y+floor/2+toOffset.get(e.to)!+w/2;fromOffset.set(e.from,fromOffset.get(e.from)!+w);toOffset.set(e.to,toOffset.get(e.to)!+w);const x1=a.x+a.w,x2=b.x,m=(x1+x2)/2;return {...e,w,path:`M${x1} ${y1} C${m} ${y1},${m} ${y2},${x2} ${y2}`};});
 return {nodes,links};
}
export type ChartIntent="trend"|"comparison"|"composition"|"distribution"|"relationship"|"flow"|"geography"|"target"|"financial"|"network";
export function recommendChart(intent:ChartIntent){const choices:Record<ChartIntent,string>={trend:"line-chart",comparison:"bar-chart",composition:"pie-chart",distribution:"histogram",relationship:"scatter-chart",flow:"sankey",geography:"choropleth",target:"gauge",financial:"candlestick",network:"network-chart"};return choices[intent];}
export function normalizeViewport(zoom:number,x:number,y:number){if(![zoom,x,y].every(Number.isFinite))throw new Error("Invalid viewport");const z=Math.max(1,Math.min(8,zoom));return {zoom:z,x:Math.max(-1,Math.min(1,x)),y:Math.max(-1,Math.min(1,y))};}
