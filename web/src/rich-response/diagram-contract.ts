export type DiagramType="flowchart"|"mindmap"|"orgchart";
export type DiagramMode="flow"|"decision"|"organization"|"mindmap"|"architecture"|"dependency"|"sequence"|"database";
export type NodeShape="box"|"decision"|"terminal"|"entity";
export type DiagramNode={id:string;label:string;shape:NodeShape;x:number;y:number};
export type DiagramEdge={id:string;from:string;to:string;label:string};
type Spec={title:string;mode:DiagramMode;nodes:DiagramNode[];edges:DiagramEdge[]};
export type DiagramBlock={ [K in DiagramType]: {type:K}&Spec }[DiagramType];
export const nodeWidth=156,nodeHeight=56,canvasLimit=12000;
const fail=():never=>{throw new Error("Invalid diagram");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return fail();return o;}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return fail();return v;}
function coord(v:unknown){if(typeof v!=="number"||!Number.isFinite(v)||v<0||v>canvasLimit)return fail();return v;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)return fail();return Array.from(v) as unknown[];}
export function parseDiagram(v:unknown,str:(v:unknown)=>string):DiagramBlock{
 const o=exact(v,["type","title","mode","nodes","edges"]);
 if(!["flowchart","mindmap","orgchart"].includes(String(o.type))||!["flow","decision","organization","mindmap","architecture","dependency","sequence","database"].includes(String(o.mode)))return fail();
 if(typeof o.type!=="string"||typeof o.mode!=="string"||o.type==="mindmap"&&o.mode!=="mindmap"||o.type==="orgchart"&&o.mode!=="organization"||o.type==="flowchart"&&["mindmap","organization"].includes(o.mode))return fail();
 const short=(v:unknown,max:number)=>{const s=str(v);if(s.length>max)return fail();return s;};
 const nodes=list(o.nodes,100).map(v=>{const n=exact(v,["id","label","shape","x","y"]);if(!["box","decision","terminal","entity"].includes(String(n.shape))||typeof n.shape!=="string")return fail();return {id:id(n.id),label:short(n.label,120),shape:n.shape as NodeShape,x:coord(n.x),y:coord(n.y)};});
 const ids=new Set(nodes.map(n=>n.id));if(!nodes.length||ids.size!==nodes.length)return fail();
 const edges=list(o.edges,200).map(v=>{const e=exact(v,["id","from","to","label"]),from=id(e.from),to=id(e.to);if(!ids.has(from)||!ids.has(to)||from===to)return fail();return {id:id(e.id),from,to,label:short(e.label,80)};});
 if(new Set(edges.map(e=>e.id)).size!==edges.length)return fail();
 if(o.type!=="flowchart"){
  const parents=new Map(nodes.map(n=>[n.id,0]));for(const e of edges){const n=parents.get(e.to)!+1;if(n>1)return fail();parents.set(e.to,n);}
  const roots=nodes.filter(n=>parents.get(n.id)===0);if(roots.length!==1)return fail();
  const seen=new Set<string>(),queue=[roots[0].id];while(queue.length){const a=queue.pop()!;if(seen.has(a))return fail();seen.add(a);for(const e of edges)if(e.from===a)queue.push(e.to);}
  if(seen.size!==nodes.length)return fail();
 }
 return {type:o.type,title:short(o.title,200),mode:o.mode,nodes,edges} as DiagramBlock;
}
export function autoLayout(diagram:DiagramBlock):DiagramBlock{
 // Topological layers for acyclic portions; cycle members fall back to a deterministic final layer.
 const depth=new Map(diagram.nodes.map(n=>[n.id,0])),indegree=new Map(diagram.nodes.map(n=>[n.id,0]));
 for(const e of diagram.edges)indegree.set(e.to,indegree.get(e.to)!+1);
 const queue=diagram.nodes.filter(n=>indegree.get(n.id)===0).map(n=>n.id),visited=new Set<string>();
 while(queue.length){const id=queue.shift()!;visited.add(id);for(const e of diagram.edges.filter(e=>e.from===id)){depth.set(e.to,Math.max(depth.get(e.to)!,depth.get(id)!+1));const k=indegree.get(e.to)!-1;indegree.set(e.to,k);if(k===0)queue.push(e.to);}}
 const last=Math.max(0,...[...visited].map(id=>depth.get(id)!))+1;
 const layers=new Map<number,DiagramNode[]>();for(const n of diagram.nodes){const d=visited.has(n.id)?depth.get(n.id)!:last;const layer=layers.get(d)??[];layer.push(n);layers.set(d,layer);}
 let y=32;const positions=new Map<string,{x:number;y:number}>();for(const d of [...layers.keys()].sort((a,b)=>a-b)){const layer=layers.get(d)!;layer.forEach((n,i)=>positions.set(n.id,{x:32+i%12*190,y:y+Math.floor(i/12)*84}));y+=Math.ceil(layer.length/12)*84+24;}
 const nodes=diagram.nodes.map(n=>({...n,...positions.get(n.id)!}));
 return {...diagram,nodes};
}
export function diagramBounds(d:DiagramBlock){return {width:Math.max(320,...d.nodes.map(n=>n.x+nodeWidth+32)),height:Math.max(180,...d.nodes.map(n=>n.y+nodeHeight+32))};}
