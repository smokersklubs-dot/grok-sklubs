import { assertDoc, assertGradient, getPage, setPage, validGroupId, type GraphicDoc, type Layer, type LinearGradient, type Page } from "./graphicdoc.ts";

export type Axis = "x" | "y";
export type Composition =
  | { kind: "align"; axis: Axis; edge: "start" | "center" | "end"; relativeTo: "selection" | "page" }
  | { kind: "distribute"; axis: Axis }
  | { kind: "translate"; dx: number; dy: number };
export interface CompositionBounds { left: number; top: number; right: number; bottom: number }
const EPS = 1e-6;
const precise = (n: number) => { const r = Math.round(n * 1e8) / 1e8; return r === 0 ? 0 : r; };
const checkRevision = (d: GraphicDoc, base?: number) => {
  if (base !== undefined && base !== d.revision) throw Error(`Revision conflict: document is at ${d.revision}`);
};
const extent = (b: CompositionBounds, axis: Axis) => axis === "x" ? b.right - b.left : b.bottom - b.top;
const leading = (b: CompositionBounds, axis: Axis) => axis === "x" ? b.left : b.top;
const trailing = (b: CompositionBounds, axis: Axis) => axis === "x" ? b.right : b.bottom;
function union(bounds: readonly CompositionBounds[]): CompositionBounds {
  if (!bounds.length) throw Error("Select at least one layer");
  return { left: Math.min(...bounds.map(b=>b.left)), top: Math.min(...bounds.map(b=>b.top)),
    right: Math.max(...bounds.map(b=>b.right)), bottom: Math.max(...bounds.map(b=>b.bottom)) };
}
/** Native document frame in page coordinates. Rotation is around the authored top-left (as in Design).
 * Ellipses use their actual curved bounds; text uses its authored frame, not font-dependent glyph bounds.
 * Decorative blur/shadow does not change composition geometry. */
export function visualBounds(l: Pick<Layer,"type"|"x"|"y"|"width"|"height"|"rotation">): CompositionBounds {
  if (![l.x,l.y,l.width,l.height,l.rotation].every(Number.isFinite) || l.width < 1 || l.height < 1)
    throw Error("Invalid composition frame");
  const a = l.rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const rx = l.width / 2, ry = l.height / 2;
  const cx = l.x + rx * c - ry * s, cy = l.y + rx * s + ry * c;
  const ex = l.type === "ellipse" ? Math.hypot(rx*c,ry*s) : Math.abs(rx*c)+Math.abs(ry*s);
  const ey = l.type === "ellipse" ? Math.hypot(rx*s,ry*c) : Math.abs(rx*s)+Math.abs(ry*c);
  return { left:cx-ex,top:cy-ey,right:cx+ex,bottom:cy+ey };
}
function expanded(page: Page, ids: readonly string[]): Layer[] {
  if (!Array.isArray(ids) || !ids.length || ids.length > page.layers.length || !ids.every(validGroupId))
    throw Error("Invalid layer selection");
  const selected = new Set(ids);
  if (selected.size !== ids.length) throw Error("Duplicate layer selection");
  const groups = new Set<string>();
  for (const id of selected) {
    const l=page.layers.find(v=>v.id===id);
    if (!l) throw Error("Unknown layer selection");
    if (l.groupId) groups.add(l.groupId);
  }
  return page.layers.filter(l=> selected.has(l.id) || (!!l.groupId && groups.has(l.groupId)));
}
/** A click on a grouped layer can select the complete flat group. Page order is retained.
 * Do not discard hidden/locked members: a mutation must explicitly refuse them rather than tear the group apart. */
export function expandGroupSelection(d: GraphicDoc, page: number, ids: readonly string[]): string[] {
  assertDoc(d);
  return expanded(getPage(d,page),ids).map(l=>l.id);
}
function mutableSelection(d: GraphicDoc, page: number, ids: readonly string[], base?: number): { pg: Page; layers: Layer[] } {
  checkRevision(d,base);assertDoc(d);
  const pg = getPage(d,page), layers = expanded(pg,ids);
  if (layers.some(l=>l.locked || !l.visible)) throw Error("Selection contains a locked or hidden layer");
  return { pg,layers };
}
function replaceLayers(d: GraphicDoc, page: number, pg: Page, changed: Map<string, Layer>): GraphicDoc {
  if (!changed.size) return d;
  const next = { ...setPage(d,page,{ ...pg,layers:pg.layers.map(l=>changed.get(l.id)??l) }),revision:d.revision+1 };
  assertDoc(next);return next;
}
/** A persistent flat selection group. Grouping never reorders or merges pixels and older documents need no migration. */
export function groupLayers(d: GraphicDoc, page: number, ids: readonly string[], groupId: string, base?: number): GraphicDoc {
  const {pg,layers}=mutableSelection(d,page,ids,base);
  if (!validGroupId(groupId) || layers.length < 2) throw Error("Select at least two layers and a valid group");
  if (layers.every(l=>l.groupId===groupId)) return d;
  if (pg.layers.some(l=>l.groupId===groupId)) throw Error("Group already exists");
  return replaceLayers(d,page,pg,new Map(layers.map(l=>[l.id,{...l,groupId}])));
}
export function ungroupLayers(d: GraphicDoc, page: number, ids: readonly string[], base?: number): GraphicDoc {
  const {pg,layers}=mutableSelection(d,page,ids,base);
  const changed=new Map<string,Layer>();
  for(const l of layers) if(l.groupId!==undefined){const {groupId:_discard,...rest}=l;changed.set(l.id,rest);}
  return replaceLayers(d,page,pg,changed);
}
interface Unit { layers: Layer[]; bounds: CompositionBounds; order: number }
function unitsOf(layers: Layer[]): Unit[] {
  const grouped=new Map<string,Layer[]>();
  for(const l of layers){
    const key=l.groupId===undefined?"layer:"+l.id:"group:"+l.groupId;
    const old=grouped.get(key);
    if(old)old.push(l);else grouped.set(key,[l]);
  }
  return [...grouped.values()].map((members,order)=>({layers:members,order,bounds:union(members.map(visualBounds))}));
}
/** Existing native pages, one immutable revision and therefore one undo step. Align/distribute group units
 * without changing their internal spacing, transforms, order, contents, crop, matte or animations.
 * Distribute uses equal non-negative visual gaps; first and last sorted units stay anchored. */
export function composeLayers(d: GraphicDoc, page: number, ids: readonly string[], op: Composition, base?: number): GraphicDoc {
  const {pg,layers}=mutableSelection(d,page,ids,base), units=unitsOf(layers);
  const changed=new Map<string,Layer>();
  function move(u:Unit,dx:number,dy:number){
    if (Math.abs(dx)<EPS && Math.abs(dy)<EPS) return;
    if(!Number.isFinite(dx)||!Number.isFinite(dy))throw Error("Invalid composition displacement");
    for(const l of u.layers)changed.set(l.id,{...l,x:Math.abs(dx)<EPS?l.x:precise(l.x+dx),y:Math.abs(dy)<EPS?l.y:precise(l.y+dy)});
  }
  if(op.kind==="translate"){
    if(!Number.isFinite(op.dx)||!Number.isFinite(op.dy))throw Error("Invalid composition displacement");
    for(const u of units)move(u,op.dx,op.dy);
  } else {
    if(op.axis!=="x"&&op.axis!=="y")throw Error("Invalid composition axis");
    const axis=op.axis, along=(u:Unit,delta:number)=>move(u,axis==="x"?delta:0,axis==="y"?delta:0);
    if(op.kind==="align"){
      if(!["start","center","end"].includes(op.edge)||!["selection","page"].includes(op.relativeTo))throw Error("Invalid alignment");
      const target=op.relativeTo==="page"?{left:0,top:0,right:pg.width,bottom:pg.height}:union(units.map(u=>u.bounds));
      const edge=(b:CompositionBounds)=>op.edge==="start"?leading(b,axis):op.edge==="end"?trailing(b,axis):(leading(b,axis)+trailing(b,axis))/2;
      for(const u of units)along(u,edge(target)-edge(u.bounds));
    } else if(op.kind==="distribute"){
      if(units.length<3)throw Error("Select at least three layers or groups");
      const sorted=[...units].sort((a,b)=>leading(a.bounds,axis)-leading(b.bounds,axis)||a.order-b.order);
      const first=sorted[0],last=sorted[sorted.length-1];
      const width=sorted.reduce((sum,u)=>sum+extent(u.bounds,axis),0);
      const gap=(trailing(last.bounds,axis)-leading(first.bounds,axis)-width)/(sorted.length-1);
      if(gap < -EPS)throw Error("Not enough space to distribute without overlap");
      let at=trailing(first.bounds,axis)+Math.max(0,gap);
      for(const u of sorted.slice(1,-1)){along(u,at-leading(u.bounds,axis));at+=extent(u.bounds,axis)+Math.max(0,gap);}
    } else throw Error("Unknown composition operation");
  }
  return replaceLayers(d,page,pg,changed);
}
/** Konva linear fill coordinates. Ellipses are authored around their local origin; other native shapes use
 * top-left coordinates. Angle 0 is left-to-right, 90 top-to-bottom. Stops are the validated native colours. */
export function gradientPoints(l: Pick<Layer,"type"|"width"|"height">, g: LinearGradient, resolveColour: (value:string)=>string = v=>v) {
  assertGradient(g);
  if ((l.type!=="rect"&&l.type!=="ellipse") || !Number.isFinite(l.width)||!Number.isFinite(l.height)||l.width<1||l.height<1)throw Error("Invalid gradient shape");
  const a=g.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const cx=l.type==="ellipse"?0:l.width/2,cy=l.type==="ellipse"?0:l.height/2;
  const r=(Math.abs(c)*l.width+Math.abs(s)*l.height)/2;
  const colorStops:(string|number)[]=[];
  for(const stop of g.stops)colorStops.push(stop.offset,resolveColour(stop.color));
  return {start:{x:precise(cx-c*r),y:precise(cy-s*r)},end:{x:precise(cx+c*r),y:precise(cy+s*r)},colorStops};
}
