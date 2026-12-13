export type Position=[number,number];
export type GeoPoint={id:string;label:string;category:string;position:Position;value:number|null};
export type GeoZone={id:string;label:string;polygons:Position[][][];value:number|null};
export type GeoRoute={id:string;label:string;coordinates:Position[];kind:"straight"|"provided"};
type Spec={title:string;attribution:string;points:GeoPoint[];zones:GeoZone[];routes:GeoRoute[]};
export type GeoBlock={type:"map"}&Spec|{type:"choropleth"}&Spec;
const invalid=():never=>{throw new Error("Invalid geographic data");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
function arr(v:unknown,max:number,min=0){if(!Array.isArray(v)||v.length>max||v.length<min)return invalid();return Array.from(v) as unknown[];}
export function position(v:unknown):Position{const a=arr(v,2,2);if(typeof a[0]!=="number"||typeof a[1]!=="number"||!Number.isFinite(a[0])||!Number.isFinite(a[1])||Math.abs(a[0])>180||Math.abs(a[1])>90)return invalid();return [a[0],a[1]];}
export function parseGeo(raw:unknown,str:(v:unknown)=>string):GeoBlock{
 const o=obj(raw,["type","title","attribution","points","zones","routes"]);if(o.type!=="map"&&o.type!=="choropleth")return invalid();
 const short=(v:unknown,max:number)=>{const s=str(v);if(s.length>max)return invalid();return s;};
 const ids=new Set<string>();let vertices=0;
 function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(v)||ids.has(v))return invalid();ids.add(v);return v;}
 function value(v:unknown){if(v===null)return null;if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e12)return invalid();return v;}
 function path(v:unknown,min:number,max:number){const p=arr(v,max,min).map(position);vertices+=p.length;if(vertices>20000)return invalid();for(let i=1;i<p.length;i++)if(Math.abs(p[i][0]-p[i-1][0])>180)return invalid();return p;}
 const points=arr(o.points,500).map(v=>{const p=obj(v,["id","label","category","position","value"]);return {id:id(p.id),label:short(p.label,120),category:short(p.category,80),position:position(p.position),value:value(p.value)};});
 const zones=arr(o.zones,100).map(v=>{const z=obj(v,["id","label","polygons","value"]);const polygons=arr(z.polygons,30,1).map(p=>arr(p,30,1).map(r=>{const ring=path(r,4,500);const a=ring[0],b=ring[ring.length-1];if(a[0]!==b[0]||a[1]!==b[1])return invalid();return ring;}));return {id:id(z.id),label:short(z.label,120),polygons,value:value(z.value)};});
 const routes=arr(o.routes,30).map(v=>{const r=obj(v,["id","label","coordinates","kind"]);if(r.kind!=="straight"&&r.kind!=="provided")return invalid();return {id:id(r.id),label:short(r.label,120),coordinates:path(r.coordinates,2,2000),kind:r.kind} as GeoRoute;});
 if(!points.length&&!zones.length&&!routes.length||o.type==="choropleth"&&!zones.length)return invalid();
 const attribution=short(o.attribution,500);if(!attribution.trim())return invalid();
 return {type:o.type,title:short(o.title,200),attribution,points,zones,routes};
}
