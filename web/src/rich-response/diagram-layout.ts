import {canvasLimit,nodeWidth,nodeHeight,type DiagramBlock} from "./diagram-contract.ts";
import type {DiagramCommand} from "./diagram-state.ts";
const clamp=(v:number)=>Math.max(0,Math.min(canvasLimit,v));
export type Alignment="left"|"right"|"top"|"bottom"|"center-x"|"center-y"|"distribute-x"|"distribute-y";
export function alignmentCommands(graph:DiagramBlock,ids:string[],mode:Alignment):DiagramCommand[]{
 const selected=graph.nodes.filter(n=>ids.includes(n.id));
 if(selected.length<2||selected.length>30||new Set(ids).size!==ids.length||selected.length!==ids.length)throw new Error("Select 2–30 nodes");
 const minX=Math.min(...selected.map(n=>n.x)),maxX=Math.max(...selected.map(n=>n.x)),minY=Math.min(...selected.map(n=>n.y)),maxY=Math.max(...selected.map(n=>n.y));
 const order=[...selected].sort((a,b)=>mode==="distribute-y"?a.y-b.y:a.x-b.x);
 if(mode==="distribute-x"||mode==="distribute-y"){
  return order.map((n,i)=>({kind:"move",id:n.id,x:mode==="distribute-x"?minX+(maxX-minX)*i/(order.length-1):n.x,y:mode==="distribute-y"?minY+(maxY-minY)*i/(order.length-1):n.y}));
 }
 return selected.map(n=>({kind:"move",id:n.id,x:mode==="left"?minX:mode==="right"?maxX:mode==="center-x"?(minX+maxX)/2:n.x,y:mode==="top"?minY:mode==="bottom"?maxY:mode==="center-y"?(minY+maxY)/2:n.y}));
}
export function translateCommands(graph:DiagramBlock,ids:string[],dx:number,dy:number):DiagramCommand[]{
 if(!Number.isFinite(dx)||!Number.isFinite(dy)||ids.length<1||ids.length>30||new Set(ids).size!==ids.length)throw new Error("Invalid translation");
 const nodes=graph.nodes.filter(n=>ids.includes(n.id));if(nodes.length!==ids.length)throw new Error("Unknown node");
 const x=Math.max(-Math.min(...nodes.map(n=>n.x)),Math.min(canvasLimit-Math.max(...nodes.map(n=>n.x)),dx));
 const y=Math.max(-Math.min(...nodes.map(n=>n.y)),Math.min(canvasLimit-Math.max(...nodes.map(n=>n.y)),dy));
 return nodes.map(n=>({kind:"move",id:n.id,x:clamp(n.x+x),y:clamp(n.y+y)}));
}
export function radialLayout(graph:DiagramBlock):DiagramBlock{
 if(graph.type!=="mindmap")throw new Error("Radial layout requires a validated mindmap");
 const children=new Map(graph.nodes.map(n=>[n.id,[] as string[]])),incoming=new Set<string>();
 for(const e of graph.edges){children.get(e.from)!.push(e.to);incoming.add(e.to);}
 const root=graph.nodes.find(n=>!incoming.has(n.id));if(!root)throw new Error("No root");
 const levels:string[][]=[[root.id]],seen=new Set([root.id]);
 for(let i=0;i<levels.length;i++){const next=levels[i].flatMap(id=>children.get(id)??[]);if(!next.length)break;for(const id of next){if(seen.has(id))throw new Error("Cycle");seen.add(id);}levels.push(next);}
 if(seen.size!==graph.nodes.length)throw new Error("Disconnected tree");
 const radii=levels.map((ids,i)=>i===0?0:Math.max(i*210,ids.length*190/(2*Math.PI)));
 for(let i=1;i<radii.length;i++)radii[i]=Math.max(radii[i],radii[i-1]+190);
 // Deep trees use compact vertical layout instead of exceeding the coordinate budget.
 if(radii[radii.length-1]*2+nodeWidth+64>canvasLimit){
  return {...graph,nodes:graph.nodes.map((n,i)=>({...n,x:32+i%8*190,y:32+Math.floor(i/8)*100}))};
 }
 const center=radii[radii.length-1]+nodeWidth+32,positions=new Map<string,{x:number;y:number}>();
 levels.forEach((ids,i)=>ids.forEach((id,j)=>{const a=-Math.PI/2+2*Math.PI*j/ids.length;positions.set(id,{x:center+radii[i]*Math.cos(a)-nodeWidth/2,y:center+radii[i]*Math.sin(a)-nodeHeight/2});}));
 return {...graph,nodes:graph.nodes.map(n=>({...n,...positions.get(n.id)!}))};
}
