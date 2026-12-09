import {parseGeo,type GeoBlock,type GeoPoint,type GeoZone,type GeoRoute,type Position} from "./geo-contract.ts";
const obj=(v:unknown)=>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Invalid GeoJSON object");return v as Record<string,unknown>;};
export function importGeoJSON(raw:string,title:string,attribution:string):GeoBlock{
 if(typeof raw!=="string"||raw.length>2_000_000)throw new Error("GeoJSON size limit");
 const root=obj(JSON.parse(raw));if(root.type!=="FeatureCollection"||!Array.isArray(root.features)||root.features.length>630||Object.hasOwn(root,"crs"))throw new Error("Unsupported GeoJSON");
 const points:GeoPoint[]=[],zones:GeoZone[]=[],routes:GeoRoute[]=[];
 root.features.forEach((v,i)=>{const f=obj(v);if(f.type!=="Feature")throw new Error("Invalid feature");const g=obj(f.geometry),p=f.properties===null?{}:obj(f.properties),id="feature_"+i,label=typeof p.label==="string"?p.label:"Feature "+(i+1),value=p.value===undefined?null:p.value;
 if(value!==null&&typeof value!=="number")throw new Error("Invalid feature value");
 if(g.type==="Point")points.push({id,label,category:typeof p.category==="string"?p.category:"",position:g.coordinates as Position,value});
 else if(g.type==="Polygon"||g.type==="MultiPolygon")zones.push({id,label,polygons:(g.type==="Polygon"?[g.coordinates]:g.coordinates) as Position[][][],value});
 else if(g.type==="LineString")routes.push({id,label,kind:p.kind==="straight"?"straight":"provided",coordinates:g.coordinates as Position[]});
 else throw new Error("Unsupported geometry");
 });
 return parseGeo({type:"map",title,attribution,points,zones,routes},v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
}
export function exportGeoJSON(g:GeoBlock){
 const validated=parseGeo(g,v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
 const feature=(id:string,properties:object,geometry:object)=>({type:"Feature",id,properties,geometry});
 return JSON.stringify({type:"FeatureCollection",attribution:validated.attribution,features:[
 ...validated.points.map(p=>feature(p.id,{label:p.label,category:p.category,value:p.value},{type:"Point",coordinates:p.position})),
 ...validated.zones.map(z=>feature(z.id,{label:z.label,value:z.value},{type:"MultiPolygon",coordinates:z.polygons})),
 ...validated.routes.map(r=>feature(r.id,{label:r.label,kind:r.kind},{type:"LineString",coordinates:r.coordinates}))
 ]},null,2);
}
