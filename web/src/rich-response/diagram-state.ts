import {radialLayout} from "./diagram-layout.ts";
import {parseDiagram,autoLayout,diagramBounds,nodeWidth,nodeHeight,type DiagramBlock,type DiagramNode,type DiagramEdge} from "./diagram-contract.ts";
export type DiagramCommand={kind:"move";id:string;x:number;y:number}|{kind:"rename";id:string;label:string}|{kind:"add-node";node:DiagramNode;edge?:DiagramEdge}|{kind:"add-edge";edge:DiagramEdge}|{kind:"remove-node";id:string}|{kind:"remove-edge";id:string}|{kind:"layout"}|{kind:"radial"}|{kind:"shape";id:string;shape:DiagramNode["shape"]};
export type DiagramState={revision:number;graph:DiagramBlock;past:DiagramBlock[];future:DiagramBlock[]};
const validate=(g:unknown)=>parseDiagram(g,v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
export function createDiagramState(graph:DiagramBlock):DiagramState{return {revision:0,graph:validate(graph),past:[],future:[]};}
export function previewDiagram(state:DiagramState,expected:number,commands:DiagramCommand[]){
 if(expected!==state.revision)throw new Error("Revision conflict");
 if(!Array.isArray(commands)||!commands.length||commands.length>30)throw new Error("Command limit");
 let g=state.graph;
 for(const c of commands){
  if(c.kind==="move"||c.kind==="rename"){
   if(!g.nodes.some(n=>n.id===c.id))throw new Error("Unknown node");
   g={...g,nodes:g.nodes.map(n=>n.id!==c.id?n:c.kind==="move"?{...n,x:c.x,y:c.y}:{...n,label:c.label})};
  }else if(c.kind==="add-node")g={...g,nodes:[...g.nodes,c.node],edges:c.edge?[...g.edges,c.edge]:g.edges};
  else if(c.kind==="add-edge")g={...g,edges:[...g.edges,c.edge]};
  else if(c.kind==="remove-node"){if(!g.nodes.some(n=>n.id===c.id))throw new Error("Unknown node");g={...g,nodes:g.nodes.filter(n=>n.id!==c.id),edges:g.edges.filter(e=>e.from!==c.id&&e.to!==c.id)};}
  else if(c.kind==="remove-edge"){if(!g.edges.some(e=>e.id===c.id))throw new Error("Unknown edge");g={...g,edges:g.edges.filter(e=>e.id!==c.id)};}
  else if(c.kind==="layout")g=autoLayout(validate(g));
  else if(c.kind==="radial")g=radialLayout(validate(g));
  else if(c.kind==="shape"){if(!g.nodes.some(n=>n.id===c.id))throw new Error("Unknown node");g={...g,nodes:g.nodes.map(n=>n.id===c.id?{...n,shape:c.shape}:n)};}
  else throw new Error("Unknown command");
 }
 return validate(g);
}
export function applyDiagram(state:DiagramState,expected:number,commands:DiagramCommand[]):DiagramState{return {revision:state.revision+1,graph:previewDiagram(state,expected,commands),past:[...state.past,state.graph].slice(-20),future:[]};}
export function moveDiagramHistory(s:DiagramState,dir:"undo"|"redo"):DiagramState{
 const undo=dir==="undo",src=undo?s.past:s.future;if(!src.length)return s;
 return {revision:s.revision+1,graph:src[src.length-1],past:undo?src.slice(0,-1):[...s.past,s.graph].slice(-20),future:undo?[...s.future,s.graph].slice(-20):src.slice(0,-1)};
}
export function edgeGeometry(a:DiagramNode,b:DiagramNode){
 const ax=a.x+nodeWidth/2,ay=a.y+nodeHeight/2,bx=b.x+nodeWidth/2,by=b.y+nodeHeight/2;
 const dx=bx-ax,dy=by-ay;
 const scale=(x:number,y:number)=>1/Math.max(Math.abs(x)/(nodeWidth/2),Math.abs(y)/(nodeHeight/2),1e-9);
 const k=Math.min(.5,scale(dx,dy)),x1=ax+dx*k,y1=ay+dy*k,x2=bx-dx*k,y2=by-dy*k;
 return {x1,y1,x2,y2,lx:(x1+x2)/2,ly:(y1+y2)/2-5};
}
const escapeXml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
export function exportDiagramSvg(graph:DiagramBlock){
 const g=validate(graph),{width,height}=diagramBounds(g),map=new Map(g.nodes.map(n=>[n.id,n]));
 const edges=g.edges.map(e=>{const p=edgeGeometry(map.get(e.from)!,map.get(e.to)!);return `<line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" stroke="#64748b" marker-end="url(#arrow)"/><text x="${p.lx}" y="${p.ly}" text-anchor="middle" font-size="10">${escapeXml(e.label)}</text>`;}).join("");
 const nodes=g.nodes.map(n=>{const x=n.x,y=n.y,w=nodeWidth,h=nodeHeight;const shape=n.shape==="decision"?`<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}"`:`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${n.shape==="terminal"?28:6}"`;return `<g>${shape} fill="#eaf2ff" stroke="#64748b"/><title>${escapeXml(n.label)}</title><text x="${x+w/2}" y="${y+h/2+4}" text-anchor="middle" font-size="11">${escapeXml(n.label.length>20?n.label.slice(0,19)+"…":n.label)}</text></g>`;}).join("");
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${escapeXml(g.title)}</title><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#64748b"/></marker></defs><rect width="100%" height="100%" fill="white"/><g fill="#172033" font-family="sans-serif">${edges}${nodes}</g></svg>`;
}
