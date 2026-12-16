import {parseGeo,position,type GeoBlock,type GeoPoint,type GeoZone,type Position} from "./geo-contract.ts";
import {distanceKm,routeLengthKm} from "./geo-math.ts";
export type GeoEdit={kind:"upsert-point";point:GeoPoint}|{kind:"remove-point";id:string}|{kind:"upsert-zone";zone:GeoZone}|{kind:"remove-zone";id:string};
const validate=(g:unknown)=>parseGeo(g,v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
export type GeoProject={revision:number;map:GeoBlock;past:GeoBlock[]};
export function createGeoProject(map:GeoBlock):GeoProject{return {revision:0,map:validate(map),past:[]};}
export function editGeoProject(p:GeoProject,expected:number,edits:GeoEdit[]):GeoProject{
 if(expected!==p.revision)throw new Error("Revision conflict");
 if(!Array.isArray(edits)||!edits.length||edits.length>20)throw new Error("Edit limit");
 let g=p.map;
 for(const e of edits){switch(e.kind){
 case "upsert-point":g={...g,points:[...g.points.filter(x=>x.id!==e.point.id),e.point]};break;
 case "remove-point":if(!g.points.some(x=>x.id===e.id))throw new Error("Unknown point");g={...g,points:g.points.filter(x=>x.id!==e.id)};break;
 case "upsert-zone":g={...g,zones:[...g.zones.filter(x=>x.id!==e.zone.id),e.zone]};break;
 case "remove-zone":if(!g.zones.some(x=>x.id===e.id))throw new Error("Unknown zone");g={...g,zones:g.zones.filter(x=>x.id!==e.id)};break;
 default:throw new Error("Invalid edit");
 }}
 return {revision:p.revision+1,map:validate(g),past:[...p.past,p.map].slice(-10)};
}
export function undoGeoProject(p:GeoProject):GeoProject{return p.past.length?{revision:p.revision+1,map:p.past[p.past.length-1],past:p.past.slice(0,-1)}:p;}
const R=6371.0088,rad=(x:number)=>x*Math.PI/180;
// Approximate spherical area for validated local rings. No topology repair.
export function ringAreaKm2(ring:Position[]){
 if(!Array.isArray(ring)||ring.length<4||ring.length>500)throw new Error("Invalid ring");
 ring.forEach(position);const a=ring[0],b=ring[ring.length-1];if(a[0]!==b[0]||a[1]!==b[1])throw new Error("Open ring");
 let sum=0;for(let i=1;i<ring.length;i++){const p=ring[i-1],q=ring[i];if(Math.abs(q[0]-p[0])>180)throw new Error("Antimeridian unsupported");sum+=rad(q[0]-p[0])*(Math.sin(rad(p[1]))+Math.sin(rad(q[1])));}
 return Math.abs(sum)*R*R/2;
}
export function zoneAreaKm2(z:GeoZone){return z.polygons.reduce((sum,rings)=>sum+Math.max(0,ringAreaKm2(rings[0])-rings.slice(1).reduce((s,r)=>s+ringAreaKm2(r),0)),0);}
export function orderWaypoints(points:GeoPoint[],startId:string,returnToStart=false){
 if(!Array.isArray(points)||points.length<2||points.length>100||new Set(points.map(p=>p.id)).size!==points.length)throw new Error("Waypoint limit");
 points.forEach(p=>position(p.position));const start=points.find(p=>p.id===startId);if(!start)throw new Error("Unknown start");
 const pending=points.filter(p=>p.id!==startId),ordered=[start];while(pending.length){const last=ordered[ordered.length-1];let best=0;for(let i=1;i<pending.length;i++)if(distanceKm(last.position,pending[i].position)<distanceKm(last.position,pending[best].position))best=i;ordered.push(pending.splice(best,1)[0]);}
 if(returnToStart)ordered.push(start);
 return {ids:ordered.map(p=>p.id),coordinates:ordered.map(p=>p.position),distanceKm:routeLengthKm(ordered.map(p=>p.position)),method:"nearest-neighbor-geodesic" as const};
}
export function densityGrid(points:GeoPoint[],project:(p:Position)=>Position,width=720,height=420,cell=24){
 if(points.length>500||!Number.isFinite(width)||!Number.isFinite(height)||!Number.isFinite(cell)||width<=0||height<=0||cell<=0||Math.ceil(width/cell)*Math.ceil(height/cell)>4000)throw new Error("Density grid limit");
 const xy=points.map(p=>project(p.position)),sigma=cell*1.5;
 const cells=Array.from({length:Math.ceil(height/cell)},(_,j)=>Array.from({length:Math.ceil(width/cell)},(_,i)=>{const x=i*cell+cell/2,y=j*cell+cell/2;let weight=0;for(const [a,b] of xy){const d2=(a-x)**2+(b-y)**2;if(d2<=9*sigma*sigma)weight+=Math.exp(-d2/(2*sigma*sigma));}return {x,y,weight};})).flat();
 const max=Math.max(0,...cells.map(c=>c.weight));return cells.map(c=>({...c,intensity:max?c.weight/max:0}));
}
